# Website Knowledge Import System

Automated system for discovering, extracting, and importing website content into the AI Knowledge Base.

## Overview

The Website Knowledge Import system allows realtors to enter their website URL once, after which the platform automatically:

1. **Discovers** all public pages via sitemap or crawling
2. **Extracts** meaningful content (removing navigation, ads, footers, etc.)
3. **Processes** content to identify page types, services, contact info, FAQs, etc.
4. **Imports** structured knowledge into the existing AI Knowledge Base
5. **Enables** AI agents to answer questions based on website content

## Setup

### Database Migration

Run the migration to create the required tables:

```bash
psql -U <user> -d <database> -f supabase/website-import-migration.sql
```

This creates three tables:

- `website_import_jobs` - Tracks each import attempt with status and progress
- `website_import_pages` - Every discovered page with its crawl state
- `website_import_config` - Per-business crawl configuration

### Dependencies

The system requires `cheerio` for HTML parsing:

```bash
npm install cheerio
```

## Usage

### Via Settings UI

1. Navigate to **Settings → Website Knowledge**
2. Enter your website URL (e.g., `https://your-realty-site.com`)
3. Click **Import Website**
4. Monitor progress in real-time
5. Once complete, AI agents can answer questions based on your website content

### Via API

**Start an import:**

```bash
POST /api/ai/website-import
Content-Type: application/json

{
  "website_url": "https://your-realty-site.com"
}
```

**Check status:**

```bash
GET /api/ai/website-import
```

**Poll for progress:**

```bash
GET /api/ai/website-import/status
```

**Delete all imported knowledge:**

```bash
DELETE /api/ai/website-import
```

## Architecture

### Crawler Pipeline

The crawler runs asynchronously and follows these phases:

1. **Queued** - Job created, awaiting execution
2. **Crawling** - Discovering pages via sitemap or link crawling
3. **Processing** - Fetching and extracting content from each page
4. **Importing** - Converting processed content to knowledge base entries
5. **Completed** - All pages processed and imported
6. **Failed** - Error occurred (error message available)

### Content Extraction

The system intelligently extracts:

- **Page content** - Headings, paragraphs, lists, FAQs
- **Business info** - Services, service areas, contact details, office hours
- **Structured data** - Agent bios, property listings, testimonials
- **Metadata** - Page type, word count, cities, services

Boilerplate is automatically removed:

- Navigation menus, headers, footers
- Cookie banners, popups, modals
- Ads, sidebars, social sharing
- Scripts, styles, tracking elements

### Knowledge Base Integration

Imported content flows directly into the existing AI Knowledge Base:

- Creates `ai_knowledge_documents` entries for each page
- Indexes content into `ai_knowledge_chunks` for retrieval
- Re-imports update existing documents (no duplicates)
- Deleted pages are removed from knowledge base on re-import

### Duplicate Detection

The system prevents duplicate knowledge entries:

- Normalizes URLs (removes tracking params, trailing slashes)
- Hashes content to detect identical pages
- Skips pages with insufficient content (< 50 words)
- Updates existing documents on re-import instead of creating duplicates

## Features

### URL Validation & Normalization

- Validates URL format and protocol
- Normalizes URLs for deduplication
- Removes tracking parameters (UTM, fbclid, gclid)
- Strips trailing slashes and fragments

### Sitemap Discovery

Checks multiple sitemap locations:

- `/sitemap.xml`
- `/sitemap_index.xml`
- `/sitemap-index.xml`
- `/wp-sitemap.xml`
- Robots.txt `Sitemap:` directive

Falls back to crawling if no sitemap found.

### Polite Crawling

- Respects robots.txt
- Rate limits requests (250ms delay)
- Concurrency limits (5 simultaneous requests)
- Timeout handling (15s per page)
- Retry logic with exponential backoff

### Page Type Classification

Automatically classifies pages as:

- Homepage, About, Services, Contact
- Listings, Agents, Testimonials
- FAQs, Blog posts, Area guides
- General pages

### Content Formatting

Processed content is formatted for optimal AI retrieval:

- Structured sections with headings
- Service lists and service areas
- Contact information
- FAQs in Q&A format
- Testimonials
- Full page content (when < 5000 words)

## Configuration

### Per-Business Settings

Each business can configure:

- Website URL
- Auto-refresh schedule (manual, daily, weekly, monthly)
- Last crawl timestamp
- Total pages imported

### Limits

- **Max pages discovered:** 200
- **Max pages crawled:** 100
- **Batch size:** 5 pages per batch
- **Min content length:** 50 words
- **Max content length:** 5000 words (for full import)

## Error Handling

The system handles common failures gracefully:

- **Invalid URLs** - Validated before crawl starts
- **Unreachable sites** - Detected and reported
- **Rate limiting** - Backs off and retries
- **Timeouts** - Configurable timeout with retries
- **DNS failures** - Clear error messages
- **SSL errors** - Reported to user
- **Non-HTML content** - Skipped automatically

Errors are surfaced in the UI with meaningful messages. No raw stack traces are exposed.

## Security

- Only crawls the specified domain (no external links)
- Validates all URLs before processing
- Sanitizes content before storage
- Respects robots.txt directives
- No credentials or sensitive data exposed
- Service-role client used for all DB operations (RLS bypassed safely)

## Performance

- Background processing (doesn't block UI)
- Concurrent page processing (5 at a time)
- Progress tracking via polling (2s intervals)
- Efficient duplicate detection
- Caches DOM parsing results
- Handles hundreds of pages efficiently

## Testing

Test with various website types:

- WordPress sites
- Wix/Squarespace sites
- Webflow sites
- Custom HTML sites
- React/Next.js sites (publicly rendered)

Verify:

- AI chatbot answers correctly from imported content
- WhatsApp AI answers correctly
- Existing AI Knowledge still works
- CRM features continue functioning
- No existing database records modified unexpectedly

## Troubleshooting

### Import stuck in "Crawling" state

Check if the website is reachable:

```bash
curl -I https://your-site.com
```

If the site is slow or has rate limiting, the crawler may take longer. Check the job status for errors.

### No pages discovered

The site may not have a sitemap and may have few internal links. Try:

1. Check if the homepage has links to other pages
2. Verify the URL is correct and accessible
3. Check browser console for errors

### Pages skipped with "Insufficient content"

Some pages (login, search results, empty pages) have < 50 words and are automatically skipped. This is expected behavior.

### Duplicate knowledge entries

The system should prevent duplicates. If you see duplicates:

1. Check that the page titles are unique
2. Verify content hash is different
3. Re-import to clean up stale entries

## Future Enhancements

Potential improvements:

- Scheduled auto-refresh (daily/weekly/monthly)
- Incremental crawls (only changed pages)
- Custom content selectors per site
- Multi-language support
- Image alt text extraction
- Video transcript extraction
- PDF content extraction
- Custom field mapping

## Files

### Library

- `src/lib/website-import/types.ts` - Type definitions
- `src/lib/website-import/url-utils.ts` - URL validation and normalization
- `src/lib/website-import/fetcher.ts` - HTTP fetching with rate limiting
- `src/lib/website-import/sitemap-discovery.ts` - Sitemap parsing
- `src/lib/website-import/content-extractor.ts` - HTML content extraction
- `src/lib/website-import/content-processor.ts` - Business info extraction
- `src/lib/website-import/knowledge-importer.ts` - Knowledge base integration
- `src/lib/website-import/crawler.ts` - Main orchestrator
- `src/lib/website-import/index.ts` - Public API

### API Routes

- `src/app/api/ai/website-import/route.ts` - CRUD operations
- `src/app/api/ai/website-import/status/route.ts` - Progress polling

### UI

- `src/components/settings/registrations/website-knowledge-import.setting.tsx` - Settings UI

### Database

- `supabase/website-import-migration.sql` - Schema migration

### Documentation

- `docs/website-import.md` - This file

## Support

For issues or questions, check:

1. Database migration was applied
2. Website URL is valid and accessible
3. Website has public content (not behind login)
4. Browser console for client-side errors
5. Server logs for backend errors
