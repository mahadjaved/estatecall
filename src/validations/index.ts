import { z } from 'zod'

export const agentSchema = z.object({
  name: z.string().min(1, 'Agent name is required').max(100),
  description: z.string().optional().or(z.literal('')),
  system_prompt: z.string().optional().or(z.literal('')),
})

export const appointmentSchema = z.object({
  lead_name: z.string().min(1, 'Lead name is required').max(100),
  lead_email: z.string().email('Invalid email address').optional().or(z.literal('')),
  lead_phone: z.string().optional().or(z.literal('')),
  scheduled_at: z.string().min(1, 'Scheduled date is required'),
  notes: z.string().optional().or(z.literal('')),
})

export const leadSchema = z.object({
  name: z.string().min(1, 'Lead name is required').max(100),
  email: z.string().email('Invalid email address').optional().or(z.literal('')),
  phone: z.string().optional().or(z.literal('')),
  source: z.string().optional().or(z.literal('')),
  notes: z.string().optional().or(z.literal('')),
})

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
})

export const listingSchema = z.object({
  title: z.string().min(1, 'Title is required').max(200),
  description: z.string().optional().or(z.literal('')),
  property_type: z.enum(['house', 'apartment', 'condo', 'townhouse', 'commercial', 'land']),
  listing_type: z.enum(['for_sale', 'for_rent']),
  status: z.enum(['available', 'pending', 'sold', 'rented', 'inactive']),
  street_address: z.string().optional().or(z.literal('')),
  city: z.string().optional().or(z.literal('')),
  state: z.string().optional().or(z.literal('')),
  zip: z.string().optional().or(z.literal('')),
  price: z.coerce.number().min(0).optional().nullable(),
  bedrooms: z.coerce.number().int().min(0).optional().nullable(),
  bathrooms: z.coerce.number().int().min(0).optional().nullable(),
  area_sqft: z.coerce.number().int().min(0).optional().nullable(),
  parking: z.coerce.number().int().min(0).optional().nullable(),
  year_built: z.coerce.number().int().min(1800).max(2100).optional().nullable(),
  virtual_tour_url: z.string().url('Invalid URL').optional().or(z.literal('')),
  features: z.array(z.string()),
  agent_id: z.string().uuid().optional().or(z.literal('')),
  is_active: z.boolean(),
  is_featured: z.boolean(),
})

export type AgentFormData = z.infer<typeof agentSchema>
export type AppointmentFormData = z.infer<typeof appointmentSchema>
export type LeadFormData = z.infer<typeof leadSchema>
export type LoginFormData = z.infer<typeof loginSchema>
export type ListingFormData = z.infer<typeof listingSchema>
