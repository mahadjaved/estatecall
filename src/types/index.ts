export interface Business {
  id: string
  user_id: string
  name: string
  slug: string
  logo_url: string | null
  phone: string | null
  email: string | null
  website: string | null
  address: string | null
  created_at: string
}

export interface Agent {
  id: string
  business_id: string
  name: string
  description: string | null
  system_prompt: string | null
  is_active: boolean
  created_at: string
}

export interface Appointment {
  id: string
  business_id: string
  agent_id: string | null
  lead_name: string
  lead_email: string | null
  lead_phone: string | null
  scheduled_at: string
  status: 'scheduled' | 'completed' | 'cancelled' | 'no_show'
  notes: string | null
  created_at: string
}

export interface Lead {
  id: string
  business_id: string
  name: string
  email: string | null
  phone: string | null
  source: string | null
  status: 'new' | 'contacted' | 'qualified' | 'converted' | 'lost'
  notes: string | null
  created_at: string
}

export interface Subscription {
  id: string
  user_id: string
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  plan_name: string
  status: string
  created_at: string
}

export type PlanTier = 'free' | 'pro' | 'business'

export type PropertyType = 'house' | 'apartment' | 'condo' | 'townhouse' | 'commercial' | 'land'
export type ListingType = 'for_sale' | 'for_rent'
export type ListingStatus = 'available' | 'pending' | 'sold' | 'rented' | 'inactive'

export interface Listing {
  id: string
  business_id: string
  title: string
  description: string | null
  property_type: PropertyType
  listing_type: ListingType
  status: ListingStatus
  street_address: string | null
  city: string | null
  state: string | null
  zip: string | null
  price: number | null
  bedrooms: number | null
  bathrooms: number | null
  area_sqft: number | null
  parking: number | null
  year_built: number | null
  virtual_tour_url: string | null
  photos: string[]
  features: string[]
  agent_id: string | null
  is_active: boolean
  is_visible_to_ai: boolean
  is_featured: boolean
  created_at: string
}

export const PROPERTY_TYPES: { value: PropertyType; label: string }[] = [
  { value: 'house', label: 'House' },
  { value: 'apartment', label: 'Apartment' },
  { value: 'condo', label: 'Condo' },
  { value: 'townhouse', label: 'Townhouse' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'land', label: 'Land' },
]

export const LISTING_TYPES: { value: ListingType; label: string }[] = [
  { value: 'for_sale', label: 'For Sale' },
  { value: 'for_rent', label: 'For Rent' },
]

export const LISTING_STATUSES: { value: ListingStatus; label: string }[] = [
  { value: 'available', label: 'Available' },
  { value: 'pending', label: 'Pending' },
  { value: 'sold', label: 'Sold' },
  { value: 'rented', label: 'Rented' },
  { value: 'inactive', label: 'Inactive' },
]

export const AVAILABLE_FEATURES = [
  'Pool', 'Garage', 'Garden', 'Balcony', 'Fireplace', 'Air Conditioning',
  'Pet Friendly', 'Gym', 'Elevator', 'Security System', 'Laundry', 'Storage',
  'Solar Panels', 'Smart Home', 'Sea View', 'City View',
]

export type WebsiteTemplate = 'atelier' | 'noir' | 'clarity' | 'pulse' | 'serenity'

export interface WebsiteSection {
  title: string
  description?: string
  icon?: string
}

export interface WebsiteTestimonial {
  name: string
  role: string
  text: string
}

export interface WebsiteStat {
  value: string
  label: string
}

export interface WebsiteSocial {
  instagram?: string
  facebook?: string
  linkedin?: string
  youtube?: string
}

export interface Website {
  id: string
  business_id: string
  template: WebsiteTemplate
  primary_color: string
  secondary_color: string
  font: string
  is_published: boolean
  is_primary: boolean
  agent_id: string | null
  site_title: string | null
  site_description: string | null
  logo_url: string | null
  hero_heading: string | null
  hero_subheading: string | null
  hero_badge: string | null
  hero_image_url: string | null
  stats: WebsiteStat[] | null
  social: WebsiteSocial | null
  about_heading: string | null
  about_text: string | null
  services_heading: string | null
  services: WebsiteSection[]
  team: WebsiteSection[]
  testimonials: WebsiteTestimonial[]
  partners: WebsiteSection[]
  faq: WebsiteSection[]
  contact_heading: string | null
  contact_text: string | null
  footer_text: string | null
  created_at: string
}

export const WEBSITE_TEMPLATES: { value: WebsiteTemplate; label: string; desc: string }[] = [
  { value: 'atelier', label: 'Atelier', desc: 'Gallery white - Warm - Quiet luxury' },
  { value: 'noir', label: 'Noir', desc: 'Editorial dark - Matte - Refined' },
]

export const WEBSITE_FONTS = [
  'Inter',
  'Cormorant Garamond',
  'Playfair Display',
  'Poppins',
  'Raleway',
  'Montserrat',
  'Lato',
  'Roboto',
]

export const ACCENT_PRESETS: { value: string; label: string }[] = [
  { value: '#9A7B4F', label: 'Champagne Bronze' },
  { value: '#A9895B', label: 'Brushed Brass' },
  { value: '#6E5638', label: 'Deep Bronze' },
  { value: '#1C1B19', label: 'Matte Black' },
  { value: '#1A3A2A', label: 'Estate Green' },
  { value: '#33414E', label: 'Slate Blue' },
]
