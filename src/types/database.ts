export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export interface Database {
  public: {
    Tables: {
      contacts: {
        Row: {
          id: string
          business_id: string
          phone_number: string
          name: string | null
          bot_status: 'active' | 'paused'
          email: string | null
          company: string | null
          lead_id: string | null
          status: 'open' | 'pending' | 'closed'
          assigned_to: string | null
          unread_count: number
          last_message_at: string | null
          last_inbound_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          business_id: string
          phone_number: string
          name?: string | null
          bot_status?: 'active' | 'paused'
          email?: string | null
          company?: string | null
          lead_id?: string | null
          status?: 'open' | 'pending' | 'closed'
          assigned_to?: string | null
          unread_count?: number
          last_message_at?: string | null
          last_inbound_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          business_id?: string
          phone_number?: string
          name?: string | null
          bot_status?: 'active' | 'paused'
          email?: string | null
          company?: string | null
          lead_id?: string | null
          status?: 'open' | 'pending' | 'closed'
          assigned_to?: string | null
          unread_count?: number
          last_message_at?: string | null
          last_inbound_at?: string | null
          created_at?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          id: string
          contact_id: string
          business_id: string
          sender: 'user' | 'bot' | 'agent'
          content: string
          message_type: string
          media_url: string | null
          wa_message_id: string | null
          status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          error_message: string | null
          timestamp: string
        }
        Insert: {
          id?: string
          contact_id: string
          business_id: string
          sender: 'user' | 'bot' | 'agent'
          content: string
          message_type?: string
          media_url?: string | null
          wa_message_id?: string | null
          status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          error_message?: string | null
          timestamp?: string
        }
        Update: {
          id?: string
          contact_id?: string
          business_id?: string
          sender?: 'user' | 'bot' | 'agent'
          content?: string
          message_type?: string
          media_url?: string | null
          wa_message_id?: string | null
          status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          error_message?: string | null
          timestamp?: string
        }
        Relationships: [
          {
            foreignKeyName: 'messages_contact_id_fkey'
            columns: ['contact_id']
            referencedRelation: 'contacts'
            referencedColumns: ['id']
          }
        ]
      }
      businesses: {
        Row: {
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
        Insert: {
          id?: string
          user_id: string
          name: string
          slug: string
          logo_url?: string | null
          phone?: string | null
          email?: string | null
          website?: string | null
          address?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          name?: string
          slug?: string
          logo_url?: string | null
          phone?: string | null
          email?: string | null
          website?: string | null
          address?: string | null
          created_at?: string
        }
        Relationships: []
      }
      agents: {
        Row: {
          id: string
          business_id: string
          name: string
          description: string | null
          system_prompt: string | null
          is_active: boolean
          created_at: string
        }
        Insert: {
          id?: string
          business_id: string
          name: string
          description?: string | null
          system_prompt?: string | null
          is_active?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          business_id?: string
          name?: string
          description?: string | null
          system_prompt?: string | null
          is_active?: boolean
          created_at?: string
        }
        Relationships: []
      }
      appointments: {
        Row: {
          id: string
          business_id: string
          agent_id: string | null
          lead_name: string
          lead_email: string | null
          lead_phone: string | null
          scheduled_at: string
          status: string
          notes: string | null
          timezone: string | null
          created_at: string
        }
        Insert: {
          id?: string
          business_id: string
          agent_id?: string | null
          lead_name: string
          lead_email?: string | null
          lead_phone?: string | null
          scheduled_at: string
          status?: string
          notes?: string | null
          timezone?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          business_id?: string
          agent_id?: string | null
          lead_name?: string
          lead_email?: string | null
          lead_phone?: string | null
          scheduled_at?: string
          status?: string
          notes?: string | null
          timezone?: string | null
          created_at?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          id: string
          business_id: string
          name: string
          email: string | null
          phone: string | null
          source: string | null
          status: string
          notes: string | null
          created_at: string
        }
        Insert: {
          id?: string
          business_id: string
          name: string
          email?: string | null
          phone?: string | null
          source?: string | null
          status?: string
          notes?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          business_id?: string
          name?: string
          email?: string | null
          phone?: string | null
          source?: string | null
          status?: string
          notes?: string | null
          created_at?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          id: string
          user_id: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          plan_name: string
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          user_id: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          plan_name?: string
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          plan_name?: string
          status?: string
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
  }
}
