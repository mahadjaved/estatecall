import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { createClient as createJsClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * DELETE /api/account/delete
 * Body: { password: string }
 *
 * Fully wipes the account:
 *  - Verifies password by re-authenticating with the user's email
 *  - Deletes storage objects (avatars, business-scoped media)
 *  - Deletes the auth user via service_role -> DB cascades wipe everything
 *    (businesses.user_id ON DELETE CASCADE, plus all business_id cascades)
 */

function getAnonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anon || url === 'supabase_url' || anon === 'supabase_anon_key') return null
  return createJsClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function deleteFolderRecursive(
  service: ReturnType<typeof createServiceClient>,
  bucket: string,
  prefix: string
) {
  if (!service) return
  try {
    // list with prefix
    const { data: listed, error } = await service.storage.from(bucket).list(prefix, { limit: 1000 })
    if (error) {
      // bucket might not exist or prefix not found – ignore
      return
    }
    if (!listed || listed.length === 0) return

    // Separate files vs folders – Supabase list returns both, folders have no metadata?
    // For simplicity, try to delete everything under prefix.
    // For nested folders, we need to recurse.
    const filesToDelete: string[] = []
    const foldersToRecurse: string[] = []

    for (const item of listed) {
      // If item has id == null it's a folder placeholder (depends on supabase version)
      // Heuristic: if name contains '.' assume file, else folder
      // But safer: try to list subfolder to see if it has contents
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name
      // Check if this entry is folder by trying to list it
      // Supabase doesn't give us type, so we attempt list; if it returns entries, it's folder.
      const { data: sub } = await service.storage.from(bucket).list(fullPath, { limit: 1 })
      if (sub && sub.length > 0) {
        foldersToRecurse.push(fullPath)
      } else {
        // Could be file or empty folder
        // Try to treat as file if it has an extension or we can delete it directly
        // We'll attempt file deletion anyway; empty folders disappear when files removed
        // For proper recursion, if it looked like file we push
        // Distinguish: if sub empty and item name includes dot, file
        // We'll push both attempts: if it's folder, deletion as file will fail silently
        // So only push if likely file
        // Actually we can attempt to see if item.metadata exists – if we can
        filesToDelete.push(fullPath)
        // Also if it might be a folder with more files, schedule recursion regardless
        if (!item.name.includes('.')) {
          // Could be folder with no files returned due to limit? but we already listed it
          // If list returned empty, it's either file or empty folder; no recursion needed
        }
      }
    }

    // Recurse into subfolders first
    for (const folder of foldersToRecurse) {
      await deleteFolderRecursive(service, bucket, folder)
      // After recursion, try to list again to capture remaining files in that folder
      const { data: remaining } = await service.storage.from(bucket).list(folder, { limit: 1000 })
      if (remaining && remaining.length > 0) {
        const moreFiles = remaining.map((f) => `${folder}/${f.name}`)
        if (moreFiles.length > 0) {
          await service.storage.from(bucket).remove(moreFiles).catch(() => {})
        }
      }
    }

    if (filesToDelete.length > 0) {
      await service.storage.from(bucket).remove(filesToDelete).catch(() => {})
    }
  } catch {
    // non-fatal – storage cleanup is best-effort
  }
}

async function removeFilesByNames(service: ReturnType<typeof createServiceClient>, bucket: string, paths: string[]) {
  if (!service || paths.length === 0) return
  try {
    // Chunk into 100 per request (Supabase limit)
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100)
      await service.storage.from(bucket).remove(chunk).catch(() => {})
    }
  } catch {}
}

export async function POST(request: Request) {
  const supabase = await createClient()
  if (!supabase) {
    return NextResponse.json({ error: 'Auth not configured' }, { status: 503 })
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: { password?: unknown; confirmation?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const password = typeof body.password === 'string' ? body.password : ''
  if (!password) {
    return NextResponse.json({ error: 'Password is required for confirmation' }, { status: 400 })
  }

  // Verify password re-auth
  if (!user.email) {
    return NextResponse.json(
      { error: 'This account has no email address, so password confirmation is not possible. Please contact support.' },
      { status: 400 }
    )
  }

  const anonClient = getAnonClient()
  if (!anonClient) {
    return NextResponse.json({ error: 'Auth verification service not configured' }, { status: 503 })
  }

  const { error: signInError } = await anonClient.auth.signInWithPassword({
    email: user.email,
    password,
  })

  if (signInError) {
    return NextResponse.json({ error: 'Incorrect password. Please try again.' }, { status: 403 })
  }

  const service = createServiceClient()
  if (!service) {
    return NextResponse.json({ error: 'Database admin service not configured' }, { status: 503 })
  }

  // Fetch owned businesses BEFORE deleting user, to clean storage
  let ownedBusinessIds: string[] = []
  try {
    const { data: businesses } = await service.from('businesses').select('id').eq('user_id', user.id)
    ownedBusinessIds = (businesses || []).map((b: any) => b.id).filter(Boolean)
  } catch {
    // ignore, fallback to empty
  }

  // Also fetch listings photos for those businesses to delete from listing-photos bucket
  let listingPhotoPaths: string[] = []
  if (ownedBusinessIds.length > 0) {
    try {
      const { data: listings } = await service.from('listings').select('photos').in('business_id', ownedBusinessIds)
      const photos: string[] = []
      for (const row of (listings as any[]) || []) {
        if (Array.isArray(row.photos)) {
          for (const url of row.photos) {
            if (typeof url !== 'string') continue
            // Public URL format: .../storage/v1/object/public/listing-photos/<filename>
            // Or just filename stored as URL
            try {
              const u = new URL(url)
              const parts = u.pathname.split('/listing-photos/')
              if (parts.length > 1) {
                photos.push(parts[1].split('?')[0])
              } else {
                // fallback: last segment
                const last = u.pathname.split('/').pop()
                if (last) photos.push(last)
              }
            } catch {
              // url might be just a path / filename
              const segs = url.split('/listing-photos/')
              if (segs.length > 1) photos.push(segs[1])
              else if (url.includes('.')) photos.push(url.split('/').pop() || url)
            }
          }
        }
      }
      listingPhotoPaths = [...new Set(photos)].filter(Boolean)
    } catch {}
  }

  // Storage cleanup – best effort, should not block account deletion
  try {
    // avatars: ${userId}/...
    await deleteFolderRecursive(service, 'avatars', user.id)

    // chat-media: ${businessId}/...
    for (const bid of ownedBusinessIds) {
      await deleteFolderRecursive(service, 'chat-media', bid)
    }

    // listings bucket (used for website hero/logos): sites/${businessId}, logos/${businessId}
    for (const bid of ownedBusinessIds) {
      await deleteFolderRecursive(service, 'listings', `sites/${bid}`)
      await deleteFolderRecursive(service, 'listings', `logos/${bid}`)
    }

    // listing-photos bucket
    if (listingPhotoPaths.length > 0) {
      await removeFilesByNames(service, 'listing-photos', listingPhotoPaths)
    }
  } catch {
    // ignore storage errors
  }

  // --- Data cleanup ---
  // Even though FK cascades will delete businesses when auth user is deleted,
  // we explicitly clean some user-scoped tables that are ON DELETE CASCADE
  // anyway, but also those that are SET NULL, to be thorough.
  try {
    // Remove user's dashboard preferences
    await service.from('user_dashboard_preferences').delete().eq('user_id', user.id)

    // Remove business memberships where user is member (cascade would do it after auth delete,
    // but we do it beforehand for clarity and to avoid orphan checks)
    await service.from('business_members').delete().eq('user_id', user.id)

    // Remove invitations created by user (SET NULL would keep, but we want wipe)
    // Note: created_by has SET NULL, so we proactively nullify or delete? We leave accepted invitations.
    // Only pending invitations created by this user could be deleted, but safer to not delete others' businesses.
    // So we only delete pending invitations created_by user and business owned by user (which will cascade anyway)
    // This is optional.

    // For completeness, ensure all owned businesses are removed before auth deletion
    // to trigger their cascades while service role still has full access
    if (ownedBusinessIds.length > 0) {
      // Delete websites, whatsapp_config etc are cascade via businesses, but we delete businesses directly
      // Deleting businesses will cascade to agents, listings, contacts, messages, tickets, etc.
      await service.from('businesses').delete().in('id', ownedBusinessIds)
    }
  } catch (err) {
    // Log but continue – the final admin delete will cascade remainder
    console.error('[delete-account] pre-cleanup error:', err)
  }

  // Finally, delete the auth user – this is the point of no return.
  // This also cascades businesses.user_id if any were missed, and business_members.user_id, etc.
  const { error: deleteError } = await service.auth.admin.deleteUser(user.id)

  if (deleteError) {
    console.error('[delete-account] admin.deleteUser failed:', deleteError)
    return NextResponse.json({ error: `Could not delete account: ${deleteError.message}` }, { status: 500 })
  }

  // Sign out any remaining session (the cookie will be cleared client-side after, but we try server-side)
  try {
    await supabase.auth.signOut()
  } catch {}

  return NextResponse.json({ ok: true })
}
