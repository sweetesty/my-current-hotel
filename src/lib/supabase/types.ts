export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      amenities: {
        Row: {
          group_key: string
          icon: string | null
          id: string
          is_active: boolean
          is_filterable: boolean
          is_highlight: boolean
          key: string
          name: string
          sort_order: number
        }
        Insert: {
          group_key: string
          icon?: string | null
          id?: string
          is_active?: boolean
          is_filterable?: boolean
          is_highlight?: boolean
          key: string
          name: string
          sort_order?: number
        }
        Update: {
          group_key?: string
          icon?: string | null
          id?: string
          is_active?: boolean
          is_filterable?: boolean
          is_highlight?: boolean
          key?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: Database["public"]["Enums"]["user_role"] | null
          after: Json | null
          before: Json | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
          ip: unknown
          summary: string | null
          trace_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: Database["public"]["Enums"]["user_role"] | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: number
          ip?: unknown
          summary?: string | null
          trace_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: Database["public"]["Enums"]["user_role"] | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: number
          ip?: unknown
          summary?: string | null
          trace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_change_requests: {
        Row: {
          adults: number
          booking_id: string
          check_in: string
          check_out: string
          children: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          delta_minor: number
          id: string
          message: string | null
          quoted_breakdown: Json | null
          quoted_payout_minor: number
          quoted_revenue_minor: number
          quoted_total_minor: number
          requested_by: string | null
          status: string
        }
        Insert: {
          adults: number
          booking_id: string
          check_in: string
          check_out: string
          children?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          delta_minor: number
          id?: string
          message?: string | null
          quoted_breakdown?: Json | null
          quoted_payout_minor: number
          quoted_revenue_minor: number
          quoted_total_minor: number
          requested_by?: string | null
          status?: string
        }
        Update: {
          adults?: number
          booking_id?: string
          check_in?: string
          check_out?: string
          children?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          delta_minor?: number
          id?: string
          message?: string | null
          quoted_breakdown?: Json | null
          quoted_payout_minor?: number
          quoted_revenue_minor?: number
          quoted_total_minor?: number
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_change_requests_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_change_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_change_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_change_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_change_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_events: {
        Row: {
          actor_id: string | null
          actor_role: Database["public"]["Enums"]["user_role"] | null
          booking_id: string
          created_at: string
          from_status: Database["public"]["Enums"]["booking_status"] | null
          id: number
          metadata: Json | null
          reason: string | null
          to_status: Database["public"]["Enums"]["booking_status"]
        }
        Insert: {
          actor_id?: string | null
          actor_role?: Database["public"]["Enums"]["user_role"] | null
          booking_id: string
          created_at?: string
          from_status?: Database["public"]["Enums"]["booking_status"] | null
          id?: number
          metadata?: Json | null
          reason?: string | null
          to_status: Database["public"]["Enums"]["booking_status"]
        }
        Update: {
          actor_id?: string | null
          actor_role?: Database["public"]["Enums"]["user_role"] | null
          booking_id?: string
          created_at?: string
          from_status?: Database["public"]["Enums"]["booking_status"] | null
          id?: number
          metadata?: Json | null
          reason?: string | null
          to_status?: Database["public"]["Enums"]["booking_status"]
        }
        Relationships: [
          {
            foreignKeyName: "booking_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_events_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_quotes: {
        Row: {
          adults: number
          cancellation_policy_snapshot: Json
          charge_currency: string
          check_in: string
          check_out: string
          children: number
          cleaning_fee_minor: number
          created_at: string
          discounts_minor: number
          expires_at: string
          extra_guest_fee_minor: number
          fx_rate_id: number | null
          guest_id: string | null
          host_payout_minor: number
          id: string
          infants: number
          listing_currency: string
          nightly_breakdown: Json
          platform_revenue_minor: number
          property_id: string
          rooms: number
          service_fee_minor: number
          subtotal_minor: number
          taxes_breakdown: Json
          taxes_minor: number
          total_minor: number
          unit_id: string
        }
        Insert: {
          adults: number
          cancellation_policy_snapshot: Json
          charge_currency: string
          check_in: string
          check_out: string
          children?: number
          cleaning_fee_minor?: number
          created_at?: string
          discounts_minor?: number
          expires_at: string
          extra_guest_fee_minor?: number
          fx_rate_id?: number | null
          guest_id?: string | null
          host_payout_minor: number
          id?: string
          infants?: number
          listing_currency: string
          nightly_breakdown: Json
          platform_revenue_minor: number
          property_id: string
          rooms?: number
          service_fee_minor?: number
          subtotal_minor: number
          taxes_breakdown?: Json
          taxes_minor?: number
          total_minor: number
          unit_id: string
        }
        Update: {
          adults?: number
          cancellation_policy_snapshot?: Json
          charge_currency?: string
          check_in?: string
          check_out?: string
          children?: number
          cleaning_fee_minor?: number
          created_at?: string
          discounts_minor?: number
          expires_at?: string
          extra_guest_fee_minor?: number
          fx_rate_id?: number | null
          guest_id?: string | null
          host_payout_minor?: number
          id?: string
          infants?: number
          listing_currency?: string
          nightly_breakdown?: Json
          platform_revenue_minor?: number
          property_id?: string
          rooms?: number
          service_fee_minor?: number
          subtotal_minor?: number
          taxes_breakdown?: Json
          taxes_minor?: number
          total_minor?: number
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_quotes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_quotes_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_quotes_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_quotes_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_transfer_claims: {
        Row: {
          bank_reference: string | null
          booking_id: string
          claimed_amount_minor: number
          claimed_currency: string
          created_at: string
          guest_id: string
          id: string
          note: string | null
          proof_path: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sender_name: string | null
          status: Database["public"]["Enums"]["transfer_claim_status"]
        }
        Insert: {
          bank_reference?: string | null
          booking_id: string
          claimed_amount_minor: number
          claimed_currency: string
          created_at?: string
          guest_id: string
          id?: string
          note?: string | null
          proof_path: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_name?: string | null
          status?: Database["public"]["Enums"]["transfer_claim_status"]
        }
        Update: {
          bank_reference?: string | null
          booking_id?: string
          claimed_amount_minor?: number
          claimed_currency?: string
          created_at?: string
          guest_id?: string
          id?: string
          note?: string | null
          proof_path?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_name?: string | null
          status?: Database["public"]["Enums"]["transfer_claim_status"]
        }
        Relationships: [
          {
            foreignKeyName: "booking_transfer_claims_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          adults: number
          arrival_time: string | null
          booking_ref: string
          cancellation_policy_snapshot: Json
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          charge_currency: string
          check_in: string
          check_out: string
          checked_in_at: string | null
          checked_out_at: string | null
          children: number
          confirmed_at: string | null
          created_at: string
          fx_rate_id: number | null
          guest_id: string
          guest_message: string | null
          hold_expires_at: string | null
          host_id: string
          host_payout_minor: number
          host_respond_by: string | null
          id: string
          idempotency_key: string | null
          infants: number
          instance_id: string | null
          listing_currency: string
          nights: number | null
          payment_status: Database["public"]["Enums"]["payment_status"]
          platform_revenue_minor: number
          price_breakdown: Json
          property_id: string
          quote_id: string | null
          refund_minor: number | null
          rooms: number
          special_requests: string | null
          status: Database["public"]["Enums"]["booking_status"]
          stay_range: unknown
          total_minor: number
          unit_id: string
          updated_at: string
        }
        Insert: {
          adults: number
          arrival_time?: string | null
          booking_ref: string
          cancellation_policy_snapshot: Json
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          charge_currency: string
          check_in: string
          check_out: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          children?: number
          confirmed_at?: string | null
          created_at?: string
          fx_rate_id?: number | null
          guest_id: string
          guest_message?: string | null
          hold_expires_at?: string | null
          host_id: string
          host_payout_minor: number
          host_respond_by?: string | null
          id?: string
          idempotency_key?: string | null
          infants?: number
          instance_id?: string | null
          listing_currency: string
          nights?: number | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          platform_revenue_minor: number
          price_breakdown: Json
          property_id: string
          quote_id?: string | null
          refund_minor?: number | null
          rooms?: number
          special_requests?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          stay_range: unknown
          total_minor: number
          unit_id: string
          updated_at?: string
        }
        Update: {
          adults?: number
          arrival_time?: string | null
          booking_ref?: string
          cancellation_policy_snapshot?: Json
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          charge_currency?: string
          check_in?: string
          check_out?: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          children?: number
          confirmed_at?: string | null
          created_at?: string
          fx_rate_id?: number | null
          guest_id?: string
          guest_message?: string | null
          hold_expires_at?: string | null
          host_id?: string
          host_payout_minor?: number
          host_respond_by?: string | null
          id?: string
          idempotency_key?: string | null
          infants?: number
          instance_id?: string | null
          listing_currency?: string
          nights?: number | null
          payment_status?: Database["public"]["Enums"]["payment_status"]
          platform_revenue_minor?: number
          price_breakdown?: Json
          property_id?: string
          quote_id?: string | null
          refund_minor?: number | null
          rooms?: number
          special_requests?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          stay_range?: unknown
          total_minor?: number
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "unit_instances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "booking_quotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      cancellation_policies: {
        Row: {
          id: string
          is_system: boolean
          name: string
          rules: Json
          summary: string
          tier: Database["public"]["Enums"]["cancellation_tier"]
        }
        Insert: {
          id?: string
          is_system?: boolean
          name: string
          rules: Json
          summary: string
          tier: Database["public"]["Enums"]["cancellation_tier"]
        }
        Update: {
          id?: string
          is_system?: boolean
          name?: string
          rules?: Json
          summary?: string
          tier?: Database["public"]["Enums"]["cancellation_tier"]
        }
        Relationships: []
      }
      chargeable_currencies: {
        Row: {
          added_at: string
          currency: string
          note: string | null
        }
        Insert: {
          added_at?: string
          currency: string
          note?: string | null
        }
        Update: {
          added_at?: string
          currency?: string
          note?: string | null
        }
        Relationships: []
      }
      consent_records: {
        Row: {
          consent_type: string
          created_at: string
          granted: boolean
          id: string
          ip: unknown
          policy_version: string
          user_id: string
        }
        Insert: {
          consent_type: string
          created_at?: string
          granted: boolean
          id?: string
          ip?: unknown
          policy_version: string
          user_id: string
        }
        Update: {
          consent_type?: string
          created_at?: string
          granted?: boolean
          id?: string
          ip?: unknown
          policy_version?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "consent_records_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consent_records_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      content_flags: {
        Row: {
          created_at: string
          detail: string | null
          entity_id: string
          entity_type: string
          id: string
          outcome: string | null
          reason: string
          reporter_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        Insert: {
          created_at?: string
          detail?: string | null
          entity_id: string
          entity_type: string
          id?: string
          outcome?: string | null
          reason: string
          reporter_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          entity_id?: string
          entity_type?: string
          id?: string
          outcome?: string | null
          reason?: string
          reporter_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_flags_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_flags_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_flags_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_flags_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      countries: {
        Row: {
          address_format: string
          code: string
          created_at: string
          default_currency: string
          default_locale: string
          guests_enabled: boolean
          host_tax_id_required: boolean
          hosts_enabled: boolean
          name: string
          phone_prefix: string | null
          registration_number_label: string | null
          requires_registration_number: boolean
          supported_payment_methods: string[]
        }
        Insert: {
          address_format?: string
          code: string
          created_at?: string
          default_currency: string
          default_locale?: string
          guests_enabled?: boolean
          host_tax_id_required?: boolean
          hosts_enabled?: boolean
          name: string
          phone_prefix?: string | null
          registration_number_label?: string | null
          requires_registration_number?: boolean
          supported_payment_methods?: string[]
        }
        Update: {
          address_format?: string
          code?: string
          created_at?: string
          default_currency?: string
          default_locale?: string
          guests_enabled?: boolean
          host_tax_id_required?: boolean
          hosts_enabled?: boolean
          name?: string
          phone_prefix?: string | null
          registration_number_label?: string | null
          requires_registration_number?: boolean
          supported_payment_methods?: string[]
        }
        Relationships: []
      }
      currencies: {
        Row: {
          code: string
          display_name: string
          is_active: boolean
          minor_unit: number
          symbol: string
        }
        Insert: {
          code: string
          display_name: string
          is_active?: boolean
          minor_unit?: number
          symbol: string
        }
        Update: {
          code?: string
          display_name?: string
          is_active?: boolean
          minor_unit?: number
          symbol?: string
        }
        Relationships: []
      }
      disputes: {
        Row: {
          against: string
          assigned_admin: string | null
          booking_id: string
          category: string
          claim_minor: number
          currency: string
          evidence: Json
          id: string
          opened_at: string
          opened_by: string | null
          provider_dispute_id: string | null
          reference: string
          resolution: string | null
          resolved_at: string | null
          resolved_minor: number | null
          sla_due_at: string
          status: Database["public"]["Enums"]["dispute_status"]
          summary: string
        }
        Insert: {
          against: string
          assigned_admin?: string | null
          booking_id: string
          category: string
          claim_minor?: number
          currency: string
          evidence?: Json
          id?: string
          opened_at?: string
          opened_by?: string | null
          provider_dispute_id?: string | null
          reference: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_minor?: number | null
          sla_due_at: string
          status?: Database["public"]["Enums"]["dispute_status"]
          summary: string
        }
        Update: {
          against?: string
          assigned_admin?: string | null
          booking_id?: string
          category?: string
          claim_minor?: number
          currency?: string
          evidence?: Json
          id?: string
          opened_at?: string
          opened_by?: string | null
          provider_dispute_id?: string | null
          reference?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_minor?: number | null
          sla_due_at?: string
          status?: Database["public"]["Enums"]["dispute_status"]
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "disputes_against_fkey"
            columns: ["against"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_against_fkey"
            columns: ["against"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_assigned_admin_fkey"
            columns: ["assigned_admin"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_assigned_admin_fkey"
            columns: ["assigned_admin"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "disputes_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_rules: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          guest_service_fee_bps: number
          host_commission_bps: number
          id: string
          scope: string
          scope_ref: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          guest_service_fee_bps: number
          host_commission_bps: number
          id?: string
          scope: string
          scope_ref?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          guest_service_fee_bps?: number
          host_commission_bps?: number
          id?: string
          scope?: string
          scope_ref?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fee_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fx_rates: {
        Row: {
          base: string
          effective_at: string
          id: number
          quote: string
          rate: number
          source: string
          spread_bps: number
        }
        Insert: {
          base: string
          effective_at?: string
          id?: number
          quote: string
          rate: number
          source: string
          spread_bps?: number
        }
        Update: {
          base?: string
          effective_at?: string
          id?: number
          quote?: string
          rate?: number
          source?: string
          spread_bps?: number
        }
        Relationships: [
          {
            foreignKeyName: "fx_rates_base_fkey"
            columns: ["base"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "fx_rates_quote_fkey"
            columns: ["quote"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      host_applications: {
        Row: {
          about: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          property_summary: string | null
          status: string
          submitted_at: string
          user_id: string
        }
        Insert: {
          about?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          property_summary?: string | null
          status?: string
          submitted_at?: string
          user_id: string
        }
        Update: {
          about?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          property_summary?: string | null
          status?: string
          submitted_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "host_applications_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "host_applications_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "host_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "host_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ical_feeds: {
        Row: {
          created_at: string
          direction: string
          export_token: string | null
          id: string
          is_active: boolean
          label: string | null
          last_error: string | null
          last_synced_at: string | null
          unit_id: string
          url: string | null
        }
        Insert: {
          created_at?: string
          direction: string
          export_token?: string | null
          id?: string
          is_active?: boolean
          label?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          unit_id: string
          url?: string | null
        }
        Update: {
          created_at?: string
          direction?: string
          export_token?: string | null
          id?: string
          is_active?: boolean
          label?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          unit_id?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ical_feeds_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          created_at: string
          endpoint: string
          expires_at: string
          key: string
          request_hash: string
          response: Json | null
          status_code: number | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          endpoint: string
          expires_at?: string
          key: string
          request_hash: string
          response?: Json | null
          status_code?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          endpoint?: string
          expires_at?: string
          key?: string
          request_hash?: string
          response?: Json | null
          status_code?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "idempotency_keys_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "idempotency_keys_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      identity_verifications: {
        Row: {
          created_at: string
          document_country: string | null
          failure_reason: string | null
          id: string
          provider: string
          provider_ref: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["verification_status"]
          user_id: string
        }
        Insert: {
          created_at?: string
          document_country?: string | null
          failure_reason?: string | null
          id?: string
          provider: string
          provider_ref?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          user_id: string
        }
        Update: {
          created_at?: string
          document_country?: string | null
          failure_reason?: string | null
          id?: string
          provider?: string
          provider_ref?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "identity_verifications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_verifications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_accounts: {
        Row: {
          account_type: string
          created_at: string
          currency: string
          id: string
          owner_id: string | null
          owner_type: string
        }
        Insert: {
          account_type: string
          created_at?: string
          currency: string
          id?: string
          owner_id?: string | null
          owner_type: string
        }
        Update: {
          account_type?: string
          created_at?: string
          currency?: string
          id?: string
          owner_id?: string | null
          owner_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_accounts_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      ledger_entries: {
        Row: {
          account_id: string
          amount_minor: number
          booking_id: string | null
          created_at: string
          currency: string
          description: string
          direction: Database["public"]["Enums"]["ledger_direction"]
          id: number
          payment_id: string | null
          payout_id: string | null
          transaction_id: string
        }
        Insert: {
          account_id: string
          amount_minor: number
          booking_id?: string | null
          created_at?: string
          currency: string
          description: string
          direction: Database["public"]["Enums"]["ledger_direction"]
          id?: number
          payment_id?: string | null
          payout_id?: string | null
          transaction_id: string
        }
        Update: {
          account_id?: string
          amount_minor?: number
          booking_id?: string | null
          created_at?: string
          currency?: string
          description?: string
          direction?: Database["public"]["Enums"]["ledger_direction"]
          id?: number
          payment_id?: string | null
          payout_id?: string | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_entries_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "ledger_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "ledger_entries_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_payout_fk"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "payouts"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_drafts: {
        Row: {
          created_at: string
          current_step: string | null
          draft: Json
          host_id: string
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          current_step?: string | null
          draft?: Json
          host_id: string
          id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_step?: string | null
          draft?: Json
          host_id?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_drafts_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_drafts_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          attachments: Json
          body: string
          body_redacted: string | null
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          flagged: boolean
          id: string
          is_system: boolean
          sender_id: string | null
          shared_property_id: string | null
          system_event: string | null
          thread_id: string
        }
        Insert: {
          attachments?: Json
          body: string
          body_redacted?: string | null
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          flagged?: boolean
          id?: string
          is_system?: boolean
          sender_id?: string | null
          shared_property_id?: string | null
          system_event?: string | null
          thread_id: string
        }
        Update: {
          attachments?: Json
          body?: string
          body_redacted?: string | null
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          flagged?: boolean
          id?: string
          is_system?: boolean
          sender_id?: string | null
          shared_property_id?: string | null
          system_event?: string | null
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_shared_property_id_fkey"
            columns: ["shared_property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_outbox: {
        Row: {
          attempts: number
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at: string
          dedupe_key: string | null
          event_key: string
          failed_at: string | null
          id: number
          last_error: string | null
          payload: Json
          read_at: string | null
          scheduled_for: string
          sent_at: string | null
          user_id: string
        }
        Insert: {
          attempts?: number
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          dedupe_key?: string | null
          event_key: string
          failed_at?: string | null
          id?: number
          last_error?: string | null
          payload: Json
          read_at?: string | null
          scheduled_for?: string
          sent_at?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          channel?: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          dedupe_key?: string | null
          event_key?: string
          failed_at?: string | null
          id?: number
          last_error?: string | null
          payload?: Json
          read_at?: string | null
          scheduled_for?: string
          sent_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_outbox_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_outbox_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          channel: Database["public"]["Enums"]["notification_channel"]
          enabled: boolean
          event_key: string
          user_id: string
        }
        Insert: {
          channel: Database["public"]["Enums"]["notification_channel"]
          enabled?: boolean
          event_key: string
          user_id: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["notification_channel"]
          enabled?: boolean
          event_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          event_key: string
          icon: string
          id: string
          link_path: string | null
          params: Json
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          event_key: string
          icon?: string
          id?: string
          link_path?: string | null
          params?: Json
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          event_key?: string
          icon?: string
          id?: string
          link_path?: string | null
          params?: Json
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_minor: number
          authorization_code: string | null
          authorization_revoked_at: string | null
          booking_id: string
          card_bank: string | null
          card_brand: string | null
          card_country: string | null
          card_last4: string | null
          channel: string | null
          created_at: string
          currency: string
          failure_code: string | null
          failure_message: string | null
          id: string
          paid_at: string | null
          provider: string
          provider_fee_minor: number | null
          provider_reference: string
          provider_transaction_id: string | null
          risk_score: number | null
          settled_amount_minor: number | null
          settled_currency: string | null
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
        }
        Insert: {
          amount_minor: number
          authorization_code?: string | null
          authorization_revoked_at?: string | null
          booking_id: string
          card_bank?: string | null
          card_brand?: string | null
          card_country?: string | null
          card_last4?: string | null
          channel?: string | null
          created_at?: string
          currency: string
          failure_code?: string | null
          failure_message?: string | null
          id?: string
          paid_at?: string | null
          provider?: string
          provider_fee_minor?: number | null
          provider_reference: string
          provider_transaction_id?: string | null
          risk_score?: number | null
          settled_amount_minor?: number | null
          settled_currency?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Update: {
          amount_minor?: number
          authorization_code?: string | null
          authorization_revoked_at?: string | null
          booking_id?: string
          card_bank?: string | null
          card_brand?: string | null
          card_country?: string | null
          card_last4?: string | null
          channel?: string | null
          created_at?: string
          currency?: string
          failure_code?: string | null
          failure_message?: string | null
          id?: string
          paid_at?: string | null
          provider?: string
          provider_fee_minor?: number | null
          provider_reference?: string
          provider_transaction_id?: string | null
          risk_score?: number | null
          settled_amount_minor?: number | null
          settled_currency?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      payout_accounts: {
        Row: {
          account_last4: string
          account_name: string
          bank_code: string
          bank_name: string
          country_code: string
          created_at: string
          currency: string
          host_id: string
          id: string
          is_default: boolean
          name_verified: boolean
          payouts_enabled: boolean
          provider: string
          recipient_code: string | null
        }
        Insert: {
          account_last4: string
          account_name: string
          bank_code: string
          bank_name: string
          country_code: string
          created_at?: string
          currency: string
          host_id: string
          id?: string
          is_default?: boolean
          name_verified?: boolean
          payouts_enabled?: boolean
          provider?: string
          recipient_code?: string | null
        }
        Update: {
          account_last4?: string
          account_name?: string
          bank_code?: string
          bank_name?: string
          country_code?: string
          created_at?: string
          currency?: string
          host_id?: string
          id?: string
          is_default?: boolean
          name_verified?: boolean
          payouts_enabled?: boolean
          provider?: string
          recipient_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payout_accounts_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payout_accounts_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payout_accounts_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_accounts_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_items: {
        Row: {
          amount_minor: number
          booking_id: string
          currency: string
          payout_id: string
        }
        Insert: {
          amount_minor: number
          booking_id: string
          currency: string
          payout_id: string
        }
        Update: {
          amount_minor?: number
          booking_id?: string
          currency?: string
          payout_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_items_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_items_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payout_items_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "payouts"
            referencedColumns: ["id"]
          },
        ]
      }
      payouts: {
        Row: {
          amount_minor: number
          created_at: string
          currency: string
          failure_message: string | null
          hold_reason: string | null
          host_id: string
          id: string
          paid_at: string | null
          payout_account_id: string | null
          period_end: string | null
          period_start: string | null
          provider_transfer_code: string | null
          reference: string
          released_at: string | null
          scheduled_for: string
          status: Database["public"]["Enums"]["payout_status"]
          updated_at: string
        }
        Insert: {
          amount_minor: number
          created_at?: string
          currency: string
          failure_message?: string | null
          hold_reason?: string | null
          host_id: string
          id?: string
          paid_at?: string | null
          payout_account_id?: string | null
          period_end?: string | null
          period_start?: string | null
          provider_transfer_code?: string | null
          reference: string
          released_at?: string | null
          scheduled_for: string
          status?: Database["public"]["Enums"]["payout_status"]
          updated_at?: string
        }
        Update: {
          amount_minor?: number
          created_at?: string
          currency?: string
          failure_message?: string | null
          hold_reason?: string | null
          host_id?: string
          id?: string
          paid_at?: string | null
          payout_account_id?: string | null
          period_end?: string | null
          period_start?: string | null
          provider_transfer_code?: string | null
          reference?: string
          released_at?: string | null
          scheduled_for?: string
          status?: Database["public"]["Enums"]["payout_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payouts_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payouts_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payouts_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payouts_payout_account_id_fkey"
            columns: ["payout_account_id"]
            isOneToOne: false
            referencedRelation: "payout_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_status: Database["public"]["Enums"]["account_status"]
          avatar_path: string | null
          bio: string | null
          city: string | null
          country_code: string | null
          created_at: string
          date_of_birth: string | null
          deleted_at: string | null
          display_name: string
          email_verified_at: string | null
          family_name: string | null
          given_name: string | null
          id: string
          identity_status: Database["public"]["Enums"]["verification_status"]
          is_superhost: boolean
          languages: string[]
          marketing_opt_in: boolean
          member_since: string
          phone_e164: string | null
          phone_verified_at: string | null
          preferred_currency: string
          preferred_locale: string
          response_rate_pct: number | null
          response_time_mins: number | null
          timezone: string
          updated_at: string
        }
        Insert: {
          account_status?: Database["public"]["Enums"]["account_status"]
          avatar_path?: string | null
          bio?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string
          date_of_birth?: string | null
          deleted_at?: string | null
          display_name: string
          email_verified_at?: string | null
          family_name?: string | null
          given_name?: string | null
          id: string
          identity_status?: Database["public"]["Enums"]["verification_status"]
          is_superhost?: boolean
          languages?: string[]
          marketing_opt_in?: boolean
          member_since?: string
          phone_e164?: string | null
          phone_verified_at?: string | null
          preferred_currency?: string
          preferred_locale?: string
          response_rate_pct?: number | null
          response_time_mins?: number | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          account_status?: Database["public"]["Enums"]["account_status"]
          avatar_path?: string | null
          bio?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string
          date_of_birth?: string | null
          deleted_at?: string | null
          display_name?: string
          email_verified_at?: string | null
          family_name?: string | null
          given_name?: string | null
          id?: string
          identity_status?: Database["public"]["Enums"]["verification_status"]
          is_superhost?: boolean
          languages?: string[]
          marketing_opt_in?: boolean
          member_since?: string
          phone_e164?: string | null
          phone_verified_at?: string | null
          preferred_currency?: string
          preferred_locale?: string
          response_rate_pct?: number | null
          response_time_mins?: number | null
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          advance_notice_hours: number
          approx_location: unknown
          booking_mode: Database["public"]["Enums"]["booking_mode"]
          booking_window_days: number
          cancellation_policy_id: string
          check_in_from: string
          check_in_until: string | null
          check_out_by: string
          city: string | null
          commission_rate_bps: number | null
          country_code: string
          created_at: string
          currency: string
          default_locale: string
          deleted_at: string | null
          host_id: string
          house_rules: Json
          id: string
          instance_count: number
          instant_book_requires_verified_id: boolean
          location: unknown
          max_nights: number
          max_occupancy: number | null
          min_nightly_minor: number | null
          min_nights: number
          moderation_notes: Json | null
          neighbourhood: string | null
          photo_count: number
          popularity_score: number
          postal_code: string | null
          property_type_id: string
          published_at: string | null
          rating_avg: number | null
          rating_count: number
          region_id: string | null
          registration_number: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          slug: string | null
          state: string | null
          status: Database["public"]["Enums"]["property_status"]
          submitted_at: string | null
          timezone: string
          unpublished_at: string | null
          updated_at: string
        }
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          advance_notice_hours?: number
          approx_location?: unknown
          booking_mode?: Database["public"]["Enums"]["booking_mode"]
          booking_window_days?: number
          cancellation_policy_id: string
          check_in_from?: string
          check_in_until?: string | null
          check_out_by?: string
          city?: string | null
          commission_rate_bps?: number | null
          country_code: string
          created_at?: string
          currency: string
          default_locale?: string
          deleted_at?: string | null
          host_id: string
          house_rules?: Json
          id?: string
          instance_count?: number
          instant_book_requires_verified_id?: boolean
          location?: unknown
          max_nights?: number
          max_occupancy?: number | null
          min_nightly_minor?: number | null
          min_nights?: number
          moderation_notes?: Json | null
          neighbourhood?: string | null
          photo_count?: number
          popularity_score?: number
          postal_code?: string | null
          property_type_id: string
          published_at?: string | null
          rating_avg?: number | null
          rating_count?: number
          region_id?: string | null
          registration_number?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          slug?: string | null
          state?: string | null
          status?: Database["public"]["Enums"]["property_status"]
          submitted_at?: string | null
          timezone?: string
          unpublished_at?: string | null
          updated_at?: string
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          advance_notice_hours?: number
          approx_location?: unknown
          booking_mode?: Database["public"]["Enums"]["booking_mode"]
          booking_window_days?: number
          cancellation_policy_id?: string
          check_in_from?: string
          check_in_until?: string | null
          check_out_by?: string
          city?: string | null
          commission_rate_bps?: number | null
          country_code?: string
          created_at?: string
          currency?: string
          default_locale?: string
          deleted_at?: string | null
          host_id?: string
          house_rules?: Json
          id?: string
          instance_count?: number
          instant_book_requires_verified_id?: boolean
          location?: unknown
          max_nights?: number
          max_occupancy?: number | null
          min_nightly_minor?: number | null
          min_nights?: number
          moderation_notes?: Json | null
          neighbourhood?: string | null
          photo_count?: number
          popularity_score?: number
          postal_code?: string | null
          property_type_id?: string
          published_at?: string | null
          rating_avg?: number | null
          rating_count?: number
          region_id?: string | null
          registration_number?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          slug?: string | null
          state?: string | null
          status?: Database["public"]["Enums"]["property_status"]
          submitted_at?: string | null
          timezone?: string
          unpublished_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "properties_cancellation_policy_id_fkey"
            columns: ["cancellation_policy_id"]
            isOneToOne: false
            referencedRelation: "cancellation_policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "properties_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "properties_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_property_type_id_fkey"
            columns: ["property_type_id"]
            isOneToOne: false
            referencedRelation: "property_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "properties_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_amenities: {
        Row: {
          amenity_id: string
          note: string | null
          property_id: string
        }
        Insert: {
          amenity_id: string
          note?: string | null
          property_id: string
        }
        Update: {
          amenity_id?: string
          note?: string | null
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_amenities_amenity_id_fkey"
            columns: ["amenity_id"]
            isOneToOne: false
            referencedRelation: "amenities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_amenities_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_custom_amenities: {
        Row: {
          created_at: string
          id: string
          label: string
          property_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          label: string
          property_id: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          property_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_custom_amenities_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_members: {
        Row: {
          accepted_at: string | null
          created_at: string
          invited_by: string | null
          permissions: string[]
          property_id: string
          user_id: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          invited_by?: string | null
          permissions?: string[]
          property_id: string
          user_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          invited_by?: string | null
          permissions?: string[]
          property_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_members_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      property_photos: {
        Row: {
          alt_text: Json
          blurhash: string | null
          created_at: string
          height: number | null
          id: string
          is_cover: boolean
          moderation_status: string
          property_id: string
          sort_order: number
          storage_path: string
          unit_id: string | null
          width: number | null
        }
        Insert: {
          alt_text?: Json
          blurhash?: string | null
          created_at?: string
          height?: number | null
          id?: string
          is_cover?: boolean
          moderation_status?: string
          property_id: string
          sort_order?: number
          storage_path: string
          unit_id?: string | null
          width?: number | null
        }
        Update: {
          alt_text?: Json
          blurhash?: string | null
          created_at?: string
          height?: number | null
          id?: string
          is_cover?: boolean
          moderation_status?: string
          property_id?: string
          sort_order?: number
          storage_path?: string
          unit_id?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "property_photos_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_photos_unit_fk"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      property_translations: {
        Row: {
          description: string | null
          getting_around: string | null
          is_machine_translated: boolean
          locale: string
          neighbourhood_description: string | null
          property_id: string
          summary: string | null
          title: string
        }
        Insert: {
          description?: string | null
          getting_around?: string | null
          is_machine_translated?: boolean
          locale: string
          neighbourhood_description?: string | null
          property_id: string
          summary?: string | null
          title: string
        }
        Update: {
          description?: string | null
          getting_around?: string | null
          is_machine_translated?: boolean
          locale?: string
          neighbourhood_description?: string | null
          property_id?: string
          summary?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_translations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_types: {
        Row: {
          category: string
          description: string | null
          icon: string | null
          id: string
          is_active: boolean
          key: string
          name: string
          sort_order: number
        }
        Insert: {
          category: string
          description?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          key: string
          name: string
          sort_order?: number
        }
        Update: {
          category?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          key?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          count: number
          expires_at: string
          key: string
          window_start: string
        }
        Insert: {
          count?: number
          expires_at: string
          key: string
          window_start?: string
        }
        Update: {
          count?: number
          expires_at?: string
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      rate_plans: {
        Row: {
          active_range: unknown
          adjustment_type: string
          adjustment_value: number
          dow_mask: number[] | null
          id: string
          is_active: boolean
          max_days_before: number | null
          max_nights: number | null
          min_days_before: number | null
          min_nights: number | null
          name: string
          priority: number
          unit_id: string
        }
        Insert: {
          active_range?: unknown
          adjustment_type: string
          adjustment_value: number
          dow_mask?: number[] | null
          id?: string
          is_active?: boolean
          max_days_before?: number | null
          max_nights?: number | null
          min_days_before?: number | null
          min_nights?: number | null
          name: string
          priority?: number
          unit_id: string
        }
        Update: {
          active_range?: unknown
          adjustment_type?: string
          adjustment_value?: number
          dow_mask?: number[] | null
          id?: string
          is_active?: boolean
          max_days_before?: number | null
          max_nights?: number | null
          min_days_before?: number | null
          min_nights?: number | null
          name?: string
          priority?: number
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_plans_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      refunds: {
        Row: {
          amount_minor: number
          booking_id: string
          completed_at: string | null
          created_at: string
          currency: string
          id: string
          initiated_by: string | null
          payment_id: string
          policy_applied: Json | null
          provider_refund_id: string | null
          reason: string
          status: string
        }
        Insert: {
          amount_minor: number
          booking_id: string
          completed_at?: string | null
          created_at?: string
          currency: string
          id?: string
          initiated_by?: string | null
          payment_id: string
          policy_applied?: Json | null
          provider_refund_id?: string | null
          reason: string
          status?: string
        }
        Update: {
          amount_minor?: number
          booking_id?: string
          completed_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          initiated_by?: string | null
          payment_id?: string
          policy_applied?: Json | null
          provider_refund_id?: string | null
          reason?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "refunds_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "refunds_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      regions: {
        Row: {
          centroid: unknown
          country_code: string
          id: string
          level: number
          name: string
          parent_id: string | null
          slug: string
        }
        Insert: {
          centroid?: unknown
          country_code: string
          id?: string
          level: number
          name: string
          parent_id?: string | null
          slug: string
        }
        Update: {
          centroid?: unknown
          country_code?: string
          id?: string
          level?: number
          name?: string
          parent_id?: string | null
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "regions_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "regions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      review_responses: {
        Row: {
          author_id: string
          body: string
          created_at: string
          review_id: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          review_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          review_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_responses_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_responses_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_responses_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: true
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          author_id: string
          body: string
          booking_id: string
          flagged_count: number
          helpful_count: number
          id: string
          locale: string
          moderation_note: string | null
          private_note: string | null
          property_id: string | null
          published_at: string | null
          rating_accuracy: number | null
          rating_checkin: number | null
          rating_cleanliness: number | null
          rating_communication: number | null
          rating_location: number | null
          rating_overall: number
          rating_value: number | null
          review_type: Database["public"]["Enums"]["review_type"]
          status: Database["public"]["Enums"]["review_status"]
          subject_id: string
          submitted_at: string
          trip_type: string | null
        }
        Insert: {
          author_id: string
          body: string
          booking_id: string
          flagged_count?: number
          helpful_count?: number
          id?: string
          locale?: string
          moderation_note?: string | null
          private_note?: string | null
          property_id?: string | null
          published_at?: string | null
          rating_accuracy?: number | null
          rating_checkin?: number | null
          rating_cleanliness?: number | null
          rating_communication?: number | null
          rating_location?: number | null
          rating_overall: number
          rating_value?: number | null
          review_type: Database["public"]["Enums"]["review_type"]
          status?: Database["public"]["Enums"]["review_status"]
          subject_id: string
          submitted_at?: string
          trip_type?: string | null
        }
        Update: {
          author_id?: string
          body?: string
          booking_id?: string
          flagged_count?: number
          helpful_count?: number
          id?: string
          locale?: string
          moderation_note?: string | null
          private_note?: string | null
          property_id?: string | null
          published_at?: string | null
          rating_accuracy?: number | null
          rating_checkin?: number | null
          rating_cleanliness?: number | null
          rating_communication?: number | null
          rating_location?: number | null
          rating_overall?: number
          rating_value?: number | null
          review_type?: Database["public"]["Enums"]["review_type"]
          status?: Database["public"]["Enums"]["review_status"]
          subject_id?: string
          submitted_at?: string
          trip_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reviews_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_searches: {
        Row: {
          alert_frequency: string
          created_at: string
          id: string
          last_alerted_at: string | null
          name: string | null
          query: Json
          user_id: string
        }
        Insert: {
          alert_frequency?: string
          created_at?: string
          id?: string
          last_alerted_at?: string | null
          name?: string | null
          query: Json
          user_id: string
        }
        Update: {
          alert_frequency?: string
          created_at?: string
          id?: string
          last_alerted_at?: string | null
          name?: string | null
          query?: Json
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_searches_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_searches_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduler_config: {
        Row: {
          key: string
          value: string
        }
        Insert: {
          key: string
          value: string
        }
        Update: {
          key?: string
          value?: string
        }
        Relationships: []
      }
      session_devices: {
        Row: {
          ip: string | null
          session_id: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          ip?: string | null
          session_id: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          ip?: string | null
          session_id?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      spatial_ref_sys: {
        Row: {
          auth_name: string | null
          auth_srid: number | null
          proj4text: string | null
          srid: number
          srtext: string | null
        }
        Insert: {
          auth_name?: string | null
          auth_srid?: number | null
          proj4text?: string | null
          srid: number
          srtext?: string | null
        }
        Update: {
          auth_name?: string | null
          auth_srid?: number | null
          proj4text?: string | null
          srid?: number
          srtext?: string | null
        }
        Relationships: []
      }
      support_tickets: {
        Row: {
          assigned_to: string | null
          booking_id: string | null
          booking_ref: string | null
          category: string
          created_at: string
          id: string
          message: string | null
          priority: string
          reference: string
          reply_to: string | null
          resolved_at: string | null
          sla_due_at: string | null
          status: string
          subject: string
          topic: string | null
          user_id: string | null
        }
        Insert: {
          assigned_to?: string | null
          booking_id?: string | null
          booking_ref?: string | null
          category: string
          created_at?: string
          id?: string
          message?: string | null
          priority?: string
          reference?: string
          reply_to?: string | null
          resolved_at?: string | null
          sla_due_at?: string | null
          status?: string
          subject: string
          topic?: string | null
          user_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          booking_id?: string | null
          booking_ref?: string | null
          category?: string
          created_at?: string
          id?: string
          message?: string | null
          priority?: string
          reference?: string
          reply_to?: string | null
          resolved_at?: string | null
          sla_due_at?: string | null
          status?: string
          subject?: string
          topic?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      taxes: {
        Row: {
          amount_minor: number | null
          applies_from: string | null
          applies_to: string | null
          calculation: string
          country_code: string | null
          currency: string | null
          exempt_age_under: number | null
          id: string
          is_active: boolean
          max_nights: number | null
          name: string
          region_id: string | null
          remitted_by: string
          tax_type: string
          value_bps: number | null
        }
        Insert: {
          amount_minor?: number | null
          applies_from?: string | null
          applies_to?: string | null
          calculation: string
          country_code?: string | null
          currency?: string | null
          exempt_age_under?: number | null
          id?: string
          is_active?: boolean
          max_nights?: number | null
          name: string
          region_id?: string | null
          remitted_by?: string
          tax_type: string
          value_bps?: number | null
        }
        Update: {
          amount_minor?: number | null
          applies_from?: string | null
          applies_to?: string | null
          calculation?: string
          country_code?: string | null
          currency?: string | null
          exempt_age_under?: number | null
          id?: string
          is_active?: boolean
          max_nights?: number | null
          name?: string
          region_id?: string | null
          remitted_by?: string
          tax_type?: string
          value_bps?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "taxes_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "taxes_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "taxes_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      thread_participants: {
        Row: {
          is_muted: boolean
          last_read_at: string | null
          role: string
          thread_id: string
          user_id: string
        }
        Insert: {
          is_muted?: boolean
          last_read_at?: string | null
          role: string
          thread_id: string
          user_id: string
        }
        Update: {
          is_muted?: boolean
          last_read_at?: string | null
          role?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "thread_participants_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "thread_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "thread_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      threads: {
        Row: {
          booking_id: string | null
          context: Database["public"]["Enums"]["thread_context"]
          created_at: string
          id: string
          is_locked: boolean
          last_message_at: string | null
          property_id: string | null
          subject: string | null
        }
        Insert: {
          booking_id?: string | null
          context: Database["public"]["Enums"]["thread_context"]
          created_at?: string
          id?: string
          is_locked?: boolean
          last_message_at?: string | null
          property_id?: string | null
          subject?: string | null
        }
        Update: {
          booking_id?: string | null
          context?: Database["public"]["Enums"]["thread_context"]
          created_at?: string
          id?: string
          is_locked?: boolean
          last_message_at?: string | null
          property_id?: string | null
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "threads_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_blocks: {
        Row: {
          created_at: string
          created_by: string | null
          external_uid: string | null
          id: string
          instance_id: string | null
          note: string | null
          reason: string
          stay_range: unknown
          unit_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          external_uid?: string | null
          id?: string
          instance_id?: string | null
          note?: string | null
          reason?: string
          stay_range: unknown
          unit_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          external_uid?: string | null
          id?: string
          instance_id?: string | null
          note?: string | null
          reason?: string
          stay_range?: unknown
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unit_blocks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_blocks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_blocks_instance_id_fkey"
            columns: ["instance_id"]
            isOneToOne: false
            referencedRelation: "unit_instances"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_blocks_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_calendar: {
        Row: {
          closed_to_arrival: boolean
          closed_to_departure: boolean
          date: string
          is_available: boolean
          min_nights: number | null
          nightly_minor: number | null
          note: string | null
          source_feed_id: string | null
          unit_id: string
        }
        Insert: {
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          date: string
          is_available?: boolean
          min_nights?: number | null
          nightly_minor?: number | null
          note?: string | null
          source_feed_id?: string | null
          unit_id: string
        }
        Update: {
          closed_to_arrival?: boolean
          closed_to_departure?: boolean
          date?: string
          is_available?: boolean
          min_nights?: number | null
          nightly_minor?: number | null
          note?: string | null
          source_feed_id?: string | null
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unit_calendar_source_feed_id_fkey"
            columns: ["source_feed_id"]
            isOneToOne: false
            referencedRelation: "ical_feeds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unit_calendar_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      unit_instances: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          label: string | null
          unit_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string | null
          unit_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string | null
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unit_instances_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          base_nightly_minor: number
          bathrooms: number
          bed_configuration: Json
          bedrooms: number
          beds: number
          children_stay_free: boolean
          cleaning_fee_minor: number
          created_at: string
          extra_guest_after: number | null
          extra_guest_fee_minor: number | null
          id: string
          is_active: boolean
          max_adults: number
          max_children: number
          max_infants: number
          max_occupancy: number
          monthly_discount_pct: number
          name: string
          property_id: string
          security_deposit_minor: number
          single_guest_discount_pct: number
          size_sqm: number | null
          sort_order: number
          unit_type: string
          updated_at: string
          weekend_nightly_minor: number | null
          weekly_discount_pct: number
        }
        Insert: {
          base_nightly_minor: number
          bathrooms?: number
          bed_configuration?: Json
          bedrooms?: number
          beds?: number
          children_stay_free?: boolean
          cleaning_fee_minor?: number
          created_at?: string
          extra_guest_after?: number | null
          extra_guest_fee_minor?: number | null
          id?: string
          is_active?: boolean
          max_adults: number
          max_children?: number
          max_infants?: number
          max_occupancy: number
          monthly_discount_pct?: number
          name: string
          property_id: string
          security_deposit_minor?: number
          single_guest_discount_pct?: number
          size_sqm?: number | null
          sort_order?: number
          unit_type: string
          updated_at?: string
          weekend_nightly_minor?: number | null
          weekly_discount_pct?: number
        }
        Update: {
          base_nightly_minor?: number
          bathrooms?: number
          bed_configuration?: Json
          bedrooms?: number
          beds?: number
          children_stay_free?: boolean
          cleaning_fee_minor?: number
          created_at?: string
          extra_guest_after?: number | null
          extra_guest_fee_minor?: number | null
          id?: string
          is_active?: boolean
          max_adults?: number
          max_children?: number
          max_infants?: number
          max_occupancy?: number
          monthly_discount_pct?: number
          name?: string
          property_id?: string
          security_deposit_minor?: number
          single_guest_discount_pct?: number
          size_sqm?: number | null
          sort_order?: number
          unit_type?: string
          updated_at?: string
          weekend_nightly_minor?: number | null
          weekly_discount_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "units_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          granted_at: string
          granted_by: string | null
          revoked_at: string | null
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Insert: {
          granted_at?: string
          granted_by?: string | null
          revoked_at?: string | null
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_sessions_meta: {
        Row: {
          id: string
          ip: unknown
          last_seen_at: string
          revoked_at: string | null
          user_agent: string | null
          user_id: string
        }
        Insert: {
          id?: string
          ip?: unknown
          last_seen_at?: string
          revoked_at?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          id?: string
          ip?: unknown
          last_seen_at?: string
          revoked_at?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_sessions_meta_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_sessions_meta_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          attempts: number
          created_at: string
          event_type: string
          id: string
          last_error: string | null
          payload: Json
          processed_at: string | null
          provider: string
          signature_ok: boolean
        }
        Insert: {
          attempts?: number
          created_at?: string
          event_type: string
          id: string
          last_error?: string | null
          payload: Json
          processed_at?: string | null
          provider?: string
          signature_ok: boolean
        }
        Update: {
          attempts?: number
          created_at?: string
          event_type?: string
          id?: string
          last_error?: string | null
          payload?: Json
          processed_at?: string | null
          provider?: string
          signature_ok?: boolean
        }
        Relationships: []
      }
      wishlist_items: {
        Row: {
          added_at: string
          note: string | null
          property_id: string
          wishlist_id: string
        }
        Insert: {
          added_at?: string
          note?: string | null
          property_id: string
          wishlist_id: string
        }
        Update: {
          added_at?: string
          note?: string | null
          property_id?: string
          wishlist_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wishlist_items_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlist_items_wishlist_id_fkey"
            columns: ["wishlist_id"]
            isOneToOne: false
            referencedRelation: "wishlists"
            referencedColumns: ["id"]
          },
        ]
      }
      wishlists: {
        Row: {
          created_at: string
          id: string
          is_public: boolean
          name: string
          share_token: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_public?: boolean
          name: string
          share_token?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_public?: boolean
          name?: string
          share_token?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wishlists_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wishlists_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      expired_with_payment_attempts: {
        Row: {
          booked_at: string | null
          booking_ref: string | null
          charge_currency: string | null
          guest_id: string | null
          payment_attempt_status:
            | Database["public"]["Enums"]["payment_status"]
            | null
          payment_attempted_at: string | null
          payment_status: Database["public"]["Enums"]["payment_status"] | null
          provider: string | null
          provider_reference: string | null
          status: Database["public"]["Enums"]["booking_status"] | null
          total_minor: number | null
        }
        Relationships: [
          {
            foreignKeyName: "bookings_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "public_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      geography_columns: {
        Row: {
          coord_dimension: number | null
          f_geography_column: unknown
          f_table_catalog: unknown
          f_table_name: unknown
          f_table_schema: unknown
          srid: number | null
          type: string | null
        }
        Relationships: []
      }
      geometry_columns: {
        Row: {
          coord_dimension: number | null
          f_geometry_column: unknown
          f_table_catalog: string | null
          f_table_name: unknown
          f_table_schema: unknown
          srid: number | null
          type: string | null
        }
        Insert: {
          coord_dimension?: number | null
          f_geometry_column?: unknown
          f_table_catalog?: string | null
          f_table_name?: unknown
          f_table_schema?: unknown
          srid?: number | null
          type?: string | null
        }
        Update: {
          coord_dimension?: number | null
          f_geometry_column?: unknown
          f_table_catalog?: string | null
          f_table_name?: unknown
          f_table_schema?: unknown
          srid?: number | null
          type?: string | null
        }
        Relationships: []
      }
      public_profiles: {
        Row: {
          avatar_path: string | null
          bio: string | null
          city: string | null
          country_code: string | null
          display_name: string | null
          id: string | null
          identity_status:
            | Database["public"]["Enums"]["verification_status"]
            | null
          is_superhost: boolean | null
          languages: string[] | null
          member_since: string | null
          response_rate_pct: number | null
          response_time_mins: number | null
        }
        Insert: {
          avatar_path?: string | null
          bio?: string | null
          city?: string | null
          country_code?: string | null
          display_name?: string | null
          id?: string | null
          identity_status?:
            | Database["public"]["Enums"]["verification_status"]
            | null
          is_superhost?: boolean | null
          languages?: string[] | null
          member_since?: string | null
          response_rate_pct?: number | null
          response_time_mins?: number | null
        }
        Update: {
          avatar_path?: string | null
          bio?: string | null
          city?: string | null
          country_code?: string | null
          display_name?: string | null
          id?: string | null
          identity_status?:
            | Database["public"]["Enums"]["verification_status"]
            | null
          is_superhost?: boolean | null
          languages?: string[] | null
          member_since?: string | null
          response_rate_pct?: number | null
          response_time_mins?: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      _postgis_deprecate: {
        Args: { newname: string; oldname: string; version: string }
        Returns: undefined
      }
      _postgis_index_extent: {
        Args: { col: string; tbl: unknown }
        Returns: unknown
      }
      _postgis_pgsql_version: { Args: never; Returns: string }
      _postgis_scripts_pgsql_version: { Args: never; Returns: string }
      _postgis_selectivity: {
        Args: { att_name: string; geom: unknown; mode?: string; tbl: unknown }
        Returns: number
      }
      _postgis_stats: {
        Args: { ""?: string; att_name: string; tbl: unknown }
        Returns: string
      }
      _st_3dintersects: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_contains: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_containsproperly: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_coveredby:
        | { Args: { geog1: unknown; geog2: unknown }; Returns: boolean }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      _st_covers:
        | { Args: { geog1: unknown; geog2: unknown }; Returns: boolean }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      _st_crosses: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_dwithin: {
        Args: {
          geog1: unknown
          geog2: unknown
          tolerance: number
          use_spheroid?: boolean
        }
        Returns: boolean
      }
      _st_equals: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      _st_intersects: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_linecrossingdirection: {
        Args: { line1: unknown; line2: unknown }
        Returns: number
      }
      _st_longestline: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      _st_maxdistance: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      _st_orderingequals: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_overlaps: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_sortablehash: { Args: { geom: unknown }; Returns: number }
      _st_touches: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      _st_voronoi: {
        Args: {
          clip?: unknown
          g1: unknown
          return_polygons?: boolean
          tolerance?: number
        }
        Returns: unknown
      }
      _st_within: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      add_unit: {
        Args: { p_property_id: string; p_unit: Json }
        Returns: {
          base_nightly_minor: number
          bathrooms: number
          bed_configuration: Json
          bedrooms: number
          beds: number
          children_stay_free: boolean
          cleaning_fee_minor: number
          created_at: string
          extra_guest_after: number | null
          extra_guest_fee_minor: number | null
          id: string
          is_active: boolean
          max_adults: number
          max_children: number
          max_infants: number
          max_occupancy: number
          monthly_discount_pct: number
          name: string
          property_id: string
          security_deposit_minor: number
          single_guest_discount_pct: number
          size_sqm: number | null
          sort_order: number
          unit_type: string
          updated_at: string
          weekend_nightly_minor: number | null
          weekly_discount_pct: number
        }
        SetofOptions: {
          from: "*"
          to: "units"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      addauth: { Args: { "": string }; Returns: boolean }
      addgeometrycolumn:
        | {
            Args: {
              catalog_name: string
              column_name: string
              new_dim: number
              new_srid_in: number
              new_type: string
              schema_name: string
              table_name: string
              use_typmod?: boolean
            }
            Returns: string
          }
        | {
            Args: {
              column_name: string
              new_dim: number
              new_srid: number
              new_type: string
              schema_name: string
              table_name: string
              use_typmod?: boolean
            }
            Returns: string
          }
        | {
            Args: {
              column_name: string
              new_dim: number
              new_srid: number
              new_type: string
              table_name: string
              use_typmod?: boolean
            }
            Returns: string
          }
      apply_ical_blocks: {
        Args: { p_dates: string[]; p_feed_id: string }
        Returns: number
      }
      apply_to_host: {
        Args: { p_about?: string; p_property_summary?: string }
        Returns: {
          about: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          property_summary: string | null
          status: string
          submitted_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "host_applications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      become_host: { Args: never; Returns: undefined }
      booking_balance_due: { Args: { p_booking_ref: string }; Returns: number }
      cancel_booking: {
        Args: { p_booking_ref: string; p_reason?: string }
        Returns: {
          booking_ref: string
          cancelled_by_side: string
          currency: string
          refund_minor: number
        }[]
      }
      close_review_windows: { Args: never; Returns: number }
      consume_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: {
          allowed: boolean
          remaining: number
          reset_at: string
        }[]
      }
      create_booking_hold: {
        Args: {
          p_guest_message?: string
          p_idempotency_key: string
          p_quote_id: string
          p_special_requests?: string
        }
        Returns: {
          adults: number
          arrival_time: string | null
          booking_ref: string
          cancellation_policy_snapshot: Json
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          charge_currency: string
          check_in: string
          check_out: string
          checked_in_at: string | null
          checked_out_at: string | null
          children: number
          confirmed_at: string | null
          created_at: string
          fx_rate_id: number | null
          guest_id: string
          guest_message: string | null
          hold_expires_at: string | null
          host_id: string
          host_payout_minor: number
          host_respond_by: string | null
          id: string
          idempotency_key: string | null
          infants: number
          instance_id: string | null
          listing_currency: string
          nights: number | null
          payment_status: Database["public"]["Enums"]["payment_status"]
          platform_revenue_minor: number
          price_breakdown: Json
          property_id: string
          quote_id: string | null
          refund_minor: number | null
          rooms: number
          special_requests: string | null
          status: Database["public"]["Enums"]["booking_status"]
          stay_range: unknown
          total_minor: number
          unit_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bookings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_export_feed: {
        Args: { p_label?: string; p_unit_id: string }
        Returns: {
          created_at: string
          direction: string
          export_token: string | null
          id: string
          is_active: boolean
          label: string | null
          last_error: string | null
          last_synced_at: string | null
          unit_id: string
          url: string | null
        }
        SetofOptions: {
          from: "*"
          to: "ical_feeds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_listing_from_draft: {
        Args: { p_draft: Json }
        Returns: {
          address_line1: string | null
          address_line2: string | null
          advance_notice_hours: number
          approx_location: unknown
          booking_mode: Database["public"]["Enums"]["booking_mode"]
          booking_window_days: number
          cancellation_policy_id: string
          check_in_from: string
          check_in_until: string | null
          check_out_by: string
          city: string | null
          commission_rate_bps: number | null
          country_code: string
          created_at: string
          currency: string
          default_locale: string
          deleted_at: string | null
          host_id: string
          house_rules: Json
          id: string
          instance_count: number
          instant_book_requires_verified_id: boolean
          location: unknown
          max_nights: number
          max_occupancy: number | null
          min_nightly_minor: number | null
          min_nights: number
          moderation_notes: Json | null
          neighbourhood: string | null
          photo_count: number
          popularity_score: number
          postal_code: string | null
          property_type_id: string
          published_at: string | null
          rating_avg: number | null
          rating_count: number
          region_id: string | null
          registration_number: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          slug: string | null
          state: string | null
          status: Database["public"]["Enums"]["property_status"]
          submitted_at: string | null
          timezone: string
          unpublished_at: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "properties"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_quote: {
        Args: {
          p_adults: number
          p_check_in: string
          p_check_out: string
          p_children?: number
          p_infants?: number
          p_rooms?: number
          p_unit_id: string
        }
        Returns: {
          adults: number
          cancellation_policy_snapshot: Json
          charge_currency: string
          check_in: string
          check_out: string
          children: number
          cleaning_fee_minor: number
          created_at: string
          discounts_minor: number
          expires_at: string
          extra_guest_fee_minor: number
          fx_rate_id: number | null
          guest_id: string | null
          host_payout_minor: number
          id: string
          infants: number
          listing_currency: string
          nightly_breakdown: Json
          platform_revenue_minor: number
          property_id: string
          rooms: number
          service_fee_minor: number
          subtotal_minor: number
          taxes_breakdown: Json
          taxes_minor: number
          total_minor: number
          unit_id: string
        }
        SetofOptions: {
          from: "*"
          to: "booking_quotes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      custom_access_token_hook: { Args: { event: Json }; Returns: Json }
      decide_booking_change: {
        Args: { p_accept: boolean; p_note?: string; p_request_id: string }
        Returns: {
          adults: number
          booking_id: string
          check_in: string
          check_out: string
          children: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          delta_minor: number
          id: string
          message: string | null
          quoted_breakdown: Json | null
          quoted_payout_minor: number
          quoted_revenue_minor: number
          quoted_total_minor: number
          requested_by: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "booking_change_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      decide_booking_request: {
        Args: { p_accept: boolean; p_booking_ref: string; p_note?: string }
        Returns: {
          adults: number
          arrival_time: string | null
          booking_ref: string
          cancellation_policy_snapshot: Json
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          charge_currency: string
          check_in: string
          check_out: string
          checked_in_at: string | null
          checked_out_at: string | null
          children: number
          confirmed_at: string | null
          created_at: string
          fx_rate_id: number | null
          guest_id: string
          guest_message: string | null
          hold_expires_at: string | null
          host_id: string
          host_payout_minor: number
          host_respond_by: string | null
          id: string
          idempotency_key: string | null
          infants: number
          instance_id: string | null
          listing_currency: string
          nights: number | null
          payment_status: Database["public"]["Enums"]["payment_status"]
          platform_revenue_minor: number
          price_breakdown: Json
          property_id: string
          quote_id: string | null
          refund_minor: number | null
          rooms: number
          special_requests: string | null
          status: Database["public"]["Enums"]["booking_status"]
          stay_range: unknown
          total_minor: number
          unit_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bookings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      decide_host_application: {
        Args: { p_application_id: string; p_approve: boolean; p_note?: string }
        Returns: {
          about: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          property_summary: string | null
          status: string
          submitted_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "host_applications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      decide_transfer_claim: {
        Args: { p_approve: boolean; p_claim_id: string; p_note?: string }
        Returns: Database["public"]["Enums"]["transfer_claim_status"]
      }
      disablelongtransactions: { Args: never; Returns: string }
      dropgeometrycolumn:
        | {
            Args: {
              catalog_name: string
              column_name: string
              schema_name: string
              table_name: string
            }
            Returns: string
          }
        | {
            Args: {
              column_name: string
              schema_name: string
              table_name: string
            }
            Returns: string
          }
        | { Args: { column_name: string; table_name: string }; Returns: string }
      dropgeometrytable:
        | {
            Args: {
              catalog_name: string
              schema_name: string
              table_name: string
            }
            Returns: string
          }
        | { Args: { schema_name: string; table_name: string }; Returns: string }
        | { Args: { table_name: string }; Returns: string }
      enablelongtransactions: { Args: never; Returns: string }
      equals: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      expire_stale_holds: { Args: never; Returns: number }
      export_my_data: { Args: never; Returns: Json }
      forget_saved_card: {
        Args: { p_authorization_code: string }
        Returns: number
      }
      geometry: { Args: { "": string }; Returns: unknown }
      geometry_above: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_below: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_cmp: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      geometry_contained_3d: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_contains: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_contains_3d: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_distance_box: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      geometry_distance_centroid: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      geometry_eq: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_ge: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_gt: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_le: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_left: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_lt: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_overabove: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_overbelow: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_overlaps: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_overlaps_3d: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_overleft: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_overright: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_right: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_same: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_same_3d: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geometry_within: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      geomfromewkt: { Args: { "": string }; Returns: unknown }
      get_approx_location: {
        Args: { p_property_id: string }
        Returns: {
          lat: number
          lng: number
        }[]
      }
      get_approx_locations: {
        Args: { p_property_ids: string[] }
        Returns: {
          lat: number
          lng: number
          property_id: string
        }[]
      }
      get_exact_location: {
        Args: { p_property: string }
        Returns: {
          address: string
          lat: number
          lng: number
        }[]
      }
      gettransactionid: { Args: never; Returns: unknown }
      host_calendar: {
        Args: { p_from: string; p_to: string; p_unit_id: string }
        Returns: {
          booked_count: number
          date: string
          is_available: boolean
          min_nights: number
          nightly_minor: number
          note: string
          total_instances: number
        }[]
      }
      is_admin_caller: { Args: never; Returns: boolean }
      longtransactionsenabled: { Args: never; Returns: boolean }
      mark_notifications_read: { Args: { p_ids?: number[] }; Returns: number }
      mark_thread_read: { Args: { p_thread_id: string }; Returns: undefined }
      my_saved_cards: {
        Args: never
        Returns: {
          authorization_code: string
          bank: string
          brand: string
          last_used_at: string
          last4: string
        }[]
      }
      my_sessions: {
        Args: never
        Returns: {
          created_at: string
          device_recorded: boolean
          id: string
          ip: string
          is_current: boolean
          last_seen_at: string
          user_agent: string
        }[]
      }
      my_sign_in_methods: { Args: never; Returns: string[] }
      notify_user: {
        Args: { p_event_key: string; p_payload: Json; p_user: string }
        Returns: undefined
      }
      populate_geometry_columns:
        | { Args: { tbl_oid: unknown; use_typmod?: boolean }; Returns: number }
        | { Args: { use_typmod?: boolean }; Returns: string }
      postgis_constraint_dims: {
        Args: { geomcolumn: string; geomschema: string; geomtable: string }
        Returns: number
      }
      postgis_constraint_srid: {
        Args: { geomcolumn: string; geomschema: string; geomtable: string }
        Returns: number
      }
      postgis_constraint_type: {
        Args: { geomcolumn: string; geomschema: string; geomtable: string }
        Returns: string
      }
      postgis_extensions_upgrade: { Args: never; Returns: string }
      postgis_full_version: { Args: never; Returns: string }
      postgis_geos_version: { Args: never; Returns: string }
      postgis_lib_build_date: { Args: never; Returns: string }
      postgis_lib_revision: { Args: never; Returns: string }
      postgis_lib_version: { Args: never; Returns: string }
      postgis_libjson_version: { Args: never; Returns: string }
      postgis_liblwgeom_version: { Args: never; Returns: string }
      postgis_libprotobuf_version: { Args: never; Returns: string }
      postgis_libxml_version: { Args: never; Returns: string }
      postgis_proj_version: { Args: never; Returns: string }
      postgis_scripts_build_date: { Args: never; Returns: string }
      postgis_scripts_installed: { Args: never; Returns: string }
      postgis_scripts_released: { Args: never; Returns: string }
      postgis_svn_version: { Args: never; Returns: string }
      postgis_type_name: {
        Args: {
          coord_dimension: number
          geomname: string
          use_new_name?: boolean
        }
        Returns: string
      }
      postgis_version: { Args: never; Returns: string }
      postgis_wagyu_version: { Args: never; Returns: string }
      preview_cancellation: {
        Args: { p_booking_ref: string }
        Returns: {
          currency: string
          refund_minor: number
          total_minor: number
        }[]
      }
      prune_session_devices: { Args: never; Returns: number }
      read_message_raw: { Args: { p_message: string }; Returns: string }
      record_ical_error: {
        Args: { p_error: string; p_feed_id: string }
        Returns: undefined
      }
      record_session_device: {
        Args: { p_ip?: string; p_user_agent: string }
        Returns: undefined
      }
      refund_booking_payment: {
        Args: {
          p_amount_minor?: number
          p_payment_id: string
          p_provider_reference?: string
          p_reason?: string
        }
        Returns: number
      }
      release_due_payouts: {
        Args: never
        Returns: {
          amount_minor: number
          currency: string
          host_id: string
          payout_id: string
          recipient_code: string
        }[]
      }
      reorder_photos: {
        Args: { p_ids: string[]; p_property_id: string }
        Returns: undefined
      }
      request_account_deletion: {
        Args: { p_cancel?: boolean }
        Returns: string
      }
      request_booking_change: {
        Args: {
          p_adults: number
          p_booking_ref: string
          p_check_in: string
          p_check_out: string
          p_children?: number
          p_message?: string
        }
        Returns: {
          adults: number
          booking_id: string
          check_in: string
          check_out: string
          children: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          delta_minor: number
          id: string
          message: string | null
          quoted_breakdown: Json | null
          quoted_payout_minor: number
          quoted_revenue_minor: number
          quoted_total_minor: number
          requested_by: string | null
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "booking_change_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      resolve_dispute: {
        Args: {
          p_amount_minor?: number
          p_dispute_id: string
          p_note?: string
          p_outcome: string
        }
        Returns: {
          against: string
          assigned_admin: string | null
          booking_id: string
          category: string
          claim_minor: number
          currency: string
          evidence: Json
          id: string
          opened_at: string
          opened_by: string | null
          provider_dispute_id: string | null
          reference: string
          resolution: string | null
          resolved_at: string | null
          resolved_minor: number | null
          sla_due_at: string
          status: Database["public"]["Enums"]["dispute_status"]
          summary: string
        }
        SetofOptions: {
          from: "*"
          to: "disputes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      revoke_my_session: { Args: { p_session_id: string }; Returns: boolean }
      set_account_status: {
        Args: { p_reason?: string; p_status: string; p_user: string }
        Returns: undefined
      }
      set_calendar_nights: {
        Args: {
          p_available?: boolean
          p_dates: string[]
          p_min_nights?: number
          p_nightly_minor?: number
          p_note?: string
          p_unit_id: string
        }
        Returns: number
      }
      set_fee_rules: {
        Args: {
          p_commission_bps: number
          p_scope?: string
          p_scope_ref?: string
          p_service_fee_bps: number
        }
        Returns: {
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          guest_service_fee_bps: number
          host_commission_bps: number
          id: string
          scope: string
          scope_ref: string | null
        }
        SetofOptions: {
          from: "*"
          to: "fee_rules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_identity_status: {
        Args: { p_reason?: string; p_status: string; p_user: string }
        Returns: undefined
      }
      set_my_listing_status: {
        Args: { p_property_id: string; p_status: string }
        Returns: {
          address_line1: string | null
          address_line2: string | null
          advance_notice_hours: number
          approx_location: unknown
          booking_mode: Database["public"]["Enums"]["booking_mode"]
          booking_window_days: number
          cancellation_policy_id: string
          check_in_from: string
          check_in_until: string | null
          check_out_by: string
          city: string | null
          commission_rate_bps: number | null
          country_code: string
          created_at: string
          currency: string
          default_locale: string
          deleted_at: string | null
          host_id: string
          house_rules: Json
          id: string
          instance_count: number
          instant_book_requires_verified_id: boolean
          location: unknown
          max_nights: number
          max_occupancy: number | null
          min_nightly_minor: number | null
          min_nights: number
          moderation_notes: Json | null
          neighbourhood: string | null
          photo_count: number
          popularity_score: number
          postal_code: string | null
          property_type_id: string
          published_at: string | null
          rating_avg: number | null
          rating_count: number
          region_id: string | null
          registration_number: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          slug: string | null
          state: string | null
          status: Database["public"]["Enums"]["property_status"]
          submitted_at: string | null
          timezone: string
          unpublished_at: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "properties"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_photo_cover: { Args: { p_photo_id: string }; Returns: undefined }
      set_taxonomy_active: {
        Args: { p_active: boolean; p_key: string; p_kind: string }
        Returns: undefined
      }
      set_user_role: {
        Args: { p_grant?: boolean; p_role: string; p_user: string }
        Returns: undefined
      }
      settle_booking_balance: {
        Args: {
          p_channel?: string
          p_paid_at?: string
          p_payment_id: string
          p_provider_fee_minor?: number
        }
        Returns: undefined
      }
      settle_booking_payment: {
        Args: {
          p_authorization_code?: string
          p_card_bank?: string
          p_card_brand?: string
          p_card_country?: string
          p_card_last4?: string
          p_channel?: string
          p_paid_at?: string
          p_payment_id: string
          p_provider_fee_minor?: number
        }
        Returns: undefined
      }
      share_listing: {
        Args: { p_property_id: string; p_thread_id: string }
        Returns: string
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      sign_in_methods: {
        Args: { p_user_ids: string[] }
        Returns: {
          providers: string[]
          user_id: string
        }[]
      }
      st_3dclosestpoint: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_3ddistance: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      st_3dintersects: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      st_3dlongestline: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_3dmakebox: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_3dmaxdistance: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      st_3dshortestline: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_addpoint: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_angle:
        | { Args: { line1: unknown; line2: unknown }; Returns: number }
        | {
            Args: { pt1: unknown; pt2: unknown; pt3: unknown; pt4?: unknown }
            Returns: number
          }
      st_area:
        | { Args: { geog: unknown; use_spheroid?: boolean }; Returns: number }
        | { Args: { "": string }; Returns: number }
      st_asencodedpolyline: {
        Args: { geom: unknown; nprecision?: number }
        Returns: string
      }
      st_asewkt: { Args: { "": string }; Returns: string }
      st_asgeojson:
        | {
            Args: { geog: unknown; maxdecimaldigits?: number; options?: number }
            Returns: string
          }
        | {
            Args: { geom: unknown; maxdecimaldigits?: number; options?: number }
            Returns: string
          }
        | {
            Args: {
              geom_column?: string
              maxdecimaldigits?: number
              pretty_bool?: boolean
              r: Record<string, unknown>
            }
            Returns: string
          }
        | { Args: { "": string }; Returns: string }
      st_asgml:
        | {
            Args: {
              geog: unknown
              id?: string
              maxdecimaldigits?: number
              nprefix?: string
              options?: number
            }
            Returns: string
          }
        | {
            Args: { geom: unknown; maxdecimaldigits?: number; options?: number }
            Returns: string
          }
        | { Args: { "": string }; Returns: string }
        | {
            Args: {
              geog: unknown
              id?: string
              maxdecimaldigits?: number
              nprefix?: string
              options?: number
              version: number
            }
            Returns: string
          }
        | {
            Args: {
              geom: unknown
              id?: string
              maxdecimaldigits?: number
              nprefix?: string
              options?: number
              version: number
            }
            Returns: string
          }
      st_askml:
        | {
            Args: { geog: unknown; maxdecimaldigits?: number; nprefix?: string }
            Returns: string
          }
        | {
            Args: { geom: unknown; maxdecimaldigits?: number; nprefix?: string }
            Returns: string
          }
        | { Args: { "": string }; Returns: string }
      st_aslatlontext: {
        Args: { geom: unknown; tmpl?: string }
        Returns: string
      }
      st_asmarc21: { Args: { format?: string; geom: unknown }; Returns: string }
      st_asmvtgeom: {
        Args: {
          bounds: unknown
          buffer?: number
          clip_geom?: boolean
          extent?: number
          geom: unknown
        }
        Returns: unknown
      }
      st_assvg:
        | {
            Args: { geog: unknown; maxdecimaldigits?: number; rel?: number }
            Returns: string
          }
        | {
            Args: { geom: unknown; maxdecimaldigits?: number; rel?: number }
            Returns: string
          }
        | { Args: { "": string }; Returns: string }
      st_astext: { Args: { "": string }; Returns: string }
      st_astwkb:
        | {
            Args: {
              geom: unknown
              prec?: number
              prec_m?: number
              prec_z?: number
              with_boxes?: boolean
              with_sizes?: boolean
            }
            Returns: string
          }
        | {
            Args: {
              geom: unknown[]
              ids: number[]
              prec?: number
              prec_m?: number
              prec_z?: number
              with_boxes?: boolean
              with_sizes?: boolean
            }
            Returns: string
          }
      st_asx3d: {
        Args: { geom: unknown; maxdecimaldigits?: number; options?: number }
        Returns: string
      }
      st_azimuth:
        | { Args: { geog1: unknown; geog2: unknown }; Returns: number }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: number }
      st_boundingdiagonal: {
        Args: { fits?: boolean; geom: unknown }
        Returns: unknown
      }
      st_buffer:
        | {
            Args: { geom: unknown; options?: string; radius: number }
            Returns: unknown
          }
        | {
            Args: { geom: unknown; quadsegs: number; radius: number }
            Returns: unknown
          }
      st_centroid: { Args: { "": string }; Returns: unknown }
      st_clipbybox2d: {
        Args: { box: unknown; geom: unknown }
        Returns: unknown
      }
      st_closestpoint: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_collect: { Args: { geom1: unknown; geom2: unknown }; Returns: unknown }
      st_concavehull: {
        Args: {
          param_allow_holes?: boolean
          param_geom: unknown
          param_pctconvex: number
        }
        Returns: unknown
      }
      st_contains: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      st_containsproperly: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      st_coorddim: { Args: { geometry: unknown }; Returns: number }
      st_coveredby:
        | { Args: { geog1: unknown; geog2: unknown }; Returns: boolean }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_covers:
        | { Args: { geog1: unknown; geog2: unknown }; Returns: boolean }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_crosses: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_curvetoline: {
        Args: { flags?: number; geom: unknown; tol?: number; toltype?: number }
        Returns: unknown
      }
      st_delaunaytriangles: {
        Args: { flags?: number; g1: unknown; tolerance?: number }
        Returns: unknown
      }
      st_difference: {
        Args: { geom1: unknown; geom2: unknown; gridsize?: number }
        Returns: unknown
      }
      st_disjoint: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      st_distance:
        | {
            Args: { geog1: unknown; geog2: unknown; use_spheroid?: boolean }
            Returns: number
          }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: number }
      st_distancesphere:
        | { Args: { geom1: unknown; geom2: unknown }; Returns: number }
        | {
            Args: { geom1: unknown; geom2: unknown; radius: number }
            Returns: number
          }
      st_distancespheroid: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      st_dwithin: {
        Args: {
          geog1: unknown
          geog2: unknown
          tolerance: number
          use_spheroid?: boolean
        }
        Returns: boolean
      }
      st_equals: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_expand:
        | { Args: { box: unknown; dx: number; dy: number }; Returns: unknown }
        | {
            Args: { box: unknown; dx: number; dy: number; dz?: number }
            Returns: unknown
          }
        | {
            Args: {
              dm?: number
              dx: number
              dy: number
              dz?: number
              geom: unknown
            }
            Returns: unknown
          }
      st_force3d: { Args: { geom: unknown; zvalue?: number }; Returns: unknown }
      st_force3dm: {
        Args: { geom: unknown; mvalue?: number }
        Returns: unknown
      }
      st_force3dz: {
        Args: { geom: unknown; zvalue?: number }
        Returns: unknown
      }
      st_force4d: {
        Args: { geom: unknown; mvalue?: number; zvalue?: number }
        Returns: unknown
      }
      st_generatepoints:
        | { Args: { area: unknown; npoints: number }; Returns: unknown }
        | {
            Args: { area: unknown; npoints: number; seed: number }
            Returns: unknown
          }
      st_geogfromtext: { Args: { "": string }; Returns: unknown }
      st_geographyfromtext: { Args: { "": string }; Returns: unknown }
      st_geohash:
        | { Args: { geog: unknown; maxchars?: number }; Returns: string }
        | { Args: { geom: unknown; maxchars?: number }; Returns: string }
      st_geomcollfromtext: { Args: { "": string }; Returns: unknown }
      st_geometricmedian: {
        Args: {
          fail_if_not_converged?: boolean
          g: unknown
          max_iter?: number
          tolerance?: number
        }
        Returns: unknown
      }
      st_geometryfromtext: { Args: { "": string }; Returns: unknown }
      st_geomfromewkt: { Args: { "": string }; Returns: unknown }
      st_geomfromgeojson:
        | { Args: { "": Json }; Returns: unknown }
        | { Args: { "": Json }; Returns: unknown }
        | { Args: { "": string }; Returns: unknown }
      st_geomfromgml: { Args: { "": string }; Returns: unknown }
      st_geomfromkml: { Args: { "": string }; Returns: unknown }
      st_geomfrommarc21: { Args: { marc21xml: string }; Returns: unknown }
      st_geomfromtext: { Args: { "": string }; Returns: unknown }
      st_gmltosql: { Args: { "": string }; Returns: unknown }
      st_hasarc: { Args: { geometry: unknown }; Returns: boolean }
      st_hausdorffdistance: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      st_hexagon: {
        Args: { cell_i: number; cell_j: number; origin?: unknown; size: number }
        Returns: unknown
      }
      st_hexagongrid: {
        Args: { bounds: unknown; size: number }
        Returns: Record<string, unknown>[]
      }
      st_interpolatepoint: {
        Args: { line: unknown; point: unknown }
        Returns: number
      }
      st_intersection: {
        Args: { geom1: unknown; geom2: unknown; gridsize?: number }
        Returns: unknown
      }
      st_intersects:
        | { Args: { geog1: unknown; geog2: unknown }; Returns: boolean }
        | { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_isvaliddetail: {
        Args: { flags?: number; geom: unknown }
        Returns: Database["public"]["CompositeTypes"]["valid_detail"]
        SetofOptions: {
          from: "*"
          to: "valid_detail"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      st_length:
        | { Args: { geog: unknown; use_spheroid?: boolean }; Returns: number }
        | { Args: { "": string }; Returns: number }
      st_letters: { Args: { font?: Json; letters: string }; Returns: unknown }
      st_linecrossingdirection: {
        Args: { line1: unknown; line2: unknown }
        Returns: number
      }
      st_linefromencodedpolyline: {
        Args: { nprecision?: number; txtin: string }
        Returns: unknown
      }
      st_linefromtext: { Args: { "": string }; Returns: unknown }
      st_linelocatepoint: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      st_linetocurve: { Args: { geometry: unknown }; Returns: unknown }
      st_locatealong: {
        Args: { geometry: unknown; leftrightoffset?: number; measure: number }
        Returns: unknown
      }
      st_locatebetween: {
        Args: {
          frommeasure: number
          geometry: unknown
          leftrightoffset?: number
          tomeasure: number
        }
        Returns: unknown
      }
      st_locatebetweenelevations: {
        Args: { fromelevation: number; geometry: unknown; toelevation: number }
        Returns: unknown
      }
      st_longestline: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_makebox2d: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_makeline: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_makevalid: {
        Args: { geom: unknown; params: string }
        Returns: unknown
      }
      st_maxdistance: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: number
      }
      st_minimumboundingcircle: {
        Args: { inputgeom: unknown; segs_per_quarter?: number }
        Returns: unknown
      }
      st_mlinefromtext: { Args: { "": string }; Returns: unknown }
      st_mpointfromtext: { Args: { "": string }; Returns: unknown }
      st_mpolyfromtext: { Args: { "": string }; Returns: unknown }
      st_multilinestringfromtext: { Args: { "": string }; Returns: unknown }
      st_multipointfromtext: { Args: { "": string }; Returns: unknown }
      st_multipolygonfromtext: { Args: { "": string }; Returns: unknown }
      st_node: { Args: { g: unknown }; Returns: unknown }
      st_normalize: { Args: { geom: unknown }; Returns: unknown }
      st_offsetcurve: {
        Args: { distance: number; line: unknown; params?: string }
        Returns: unknown
      }
      st_orderingequals: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      st_overlaps: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: boolean
      }
      st_perimeter: {
        Args: { geog: unknown; use_spheroid?: boolean }
        Returns: number
      }
      st_pointfromtext: { Args: { "": string }; Returns: unknown }
      st_pointm: {
        Args: {
          mcoordinate: number
          srid?: number
          xcoordinate: number
          ycoordinate: number
        }
        Returns: unknown
      }
      st_pointz: {
        Args: {
          srid?: number
          xcoordinate: number
          ycoordinate: number
          zcoordinate: number
        }
        Returns: unknown
      }
      st_pointzm: {
        Args: {
          mcoordinate: number
          srid?: number
          xcoordinate: number
          ycoordinate: number
          zcoordinate: number
        }
        Returns: unknown
      }
      st_polyfromtext: { Args: { "": string }; Returns: unknown }
      st_polygonfromtext: { Args: { "": string }; Returns: unknown }
      st_project: {
        Args: { azimuth: number; distance: number; geog: unknown }
        Returns: unknown
      }
      st_quantizecoordinates: {
        Args: {
          g: unknown
          prec_m?: number
          prec_x: number
          prec_y?: number
          prec_z?: number
        }
        Returns: unknown
      }
      st_reduceprecision: {
        Args: { geom: unknown; gridsize: number }
        Returns: unknown
      }
      st_relate: { Args: { geom1: unknown; geom2: unknown }; Returns: string }
      st_removerepeatedpoints: {
        Args: { geom: unknown; tolerance?: number }
        Returns: unknown
      }
      st_segmentize: {
        Args: { geog: unknown; max_segment_length: number }
        Returns: unknown
      }
      st_setsrid:
        | { Args: { geog: unknown; srid: number }; Returns: unknown }
        | { Args: { geom: unknown; srid: number }; Returns: unknown }
      st_sharedpaths: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_shortestline: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_simplifypolygonhull: {
        Args: { geom: unknown; is_outer?: boolean; vertex_fraction: number }
        Returns: unknown
      }
      st_split: { Args: { geom1: unknown; geom2: unknown }; Returns: unknown }
      st_square: {
        Args: { cell_i: number; cell_j: number; origin?: unknown; size: number }
        Returns: unknown
      }
      st_squaregrid: {
        Args: { bounds: unknown; size: number }
        Returns: Record<string, unknown>[]
      }
      st_srid:
        | { Args: { geog: unknown }; Returns: number }
        | { Args: { geom: unknown }; Returns: number }
      st_subdivide: {
        Args: { geom: unknown; gridsize?: number; maxvertices?: number }
        Returns: unknown[]
      }
      st_swapordinates: {
        Args: { geom: unknown; ords: unknown }
        Returns: unknown
      }
      st_symdifference: {
        Args: { geom1: unknown; geom2: unknown; gridsize?: number }
        Returns: unknown
      }
      st_symmetricdifference: {
        Args: { geom1: unknown; geom2: unknown }
        Returns: unknown
      }
      st_tileenvelope: {
        Args: {
          bounds?: unknown
          margin?: number
          x: number
          y: number
          zoom: number
        }
        Returns: unknown
      }
      st_touches: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_transform:
        | {
            Args: { from_proj: string; geom: unknown; to_proj: string }
            Returns: unknown
          }
        | {
            Args: { from_proj: string; geom: unknown; to_srid: number }
            Returns: unknown
          }
        | { Args: { geom: unknown; to_proj: string }; Returns: unknown }
      st_triangulatepolygon: { Args: { g1: unknown }; Returns: unknown }
      st_union:
        | { Args: { geom1: unknown; geom2: unknown }; Returns: unknown }
        | {
            Args: { geom1: unknown; geom2: unknown; gridsize: number }
            Returns: unknown
          }
      st_voronoilines: {
        Args: { extend_to?: unknown; g1: unknown; tolerance?: number }
        Returns: unknown
      }
      st_voronoipolygons: {
        Args: { extend_to?: unknown; g1: unknown; tolerance?: number }
        Returns: unknown
      }
      st_within: { Args: { geom1: unknown; geom2: unknown }; Returns: boolean }
      st_wkbtosql: { Args: { wkb: string }; Returns: unknown }
      st_wkttosql: { Args: { "": string }; Returns: unknown }
      st_wrapx: {
        Args: { geom: unknown; move: number; wrap: number }
        Returns: unknown
      }
      start_thread: {
        Args: {
          p_body?: string
          p_booking_id?: string
          p_property_id?: string
          p_subject?: string
        }
        Returns: string
      }
      submit_identity_verification: {
        Args: { p_document_country: string; p_folder: string }
        Returns: {
          created_at: string
          document_country: string | null
          failure_reason: string | null
          id: string
          provider: string
          provider_ref: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["verification_status"]
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "identity_verifications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      submit_transfer_claim: {
        Args: {
          p_bank_reference?: string
          p_booking_ref: string
          p_claimed_amount_minor: number
          p_note?: string
          p_proof_path: string
          p_sender_name?: string
        }
        Returns: string
      }
      sweep_rate_limits: { Args: never; Returns: number }
      unaccent: { Args: { "": string }; Returns: string }
      unit_availability: {
        Args: { p_check_in: string; p_check_out: string; p_unit_id: string }
        Returns: {
          instances_left: number
          total_instances: number
        }[]
      }
      unit_blocked_dates: {
        Args: {
          p_from: string
          p_rooms?: number
          p_to: string
          p_unit_id: string
        }
        Returns: string[]
      }
      unit_room_usage: {
        Args: { p_unit_id: string }
        Returns: {
          booked: number
          total: number
        }[]
      }
      unlockrows: { Args: { "": string }; Returns: number }
      update_listing: {
        Args: { p_patch: Json; p_property_id: string }
        Returns: {
          address_line1: string | null
          address_line2: string | null
          advance_notice_hours: number
          approx_location: unknown
          booking_mode: Database["public"]["Enums"]["booking_mode"]
          booking_window_days: number
          cancellation_policy_id: string
          check_in_from: string
          check_in_until: string | null
          check_out_by: string
          city: string | null
          commission_rate_bps: number | null
          country_code: string
          created_at: string
          currency: string
          default_locale: string
          deleted_at: string | null
          host_id: string
          house_rules: Json
          id: string
          instance_count: number
          instant_book_requires_verified_id: boolean
          location: unknown
          max_nights: number
          max_occupancy: number | null
          min_nightly_minor: number | null
          min_nights: number
          moderation_notes: Json | null
          neighbourhood: string | null
          photo_count: number
          popularity_score: number
          postal_code: string | null
          property_type_id: string
          published_at: string | null
          rating_avg: number | null
          rating_count: number
          region_id: string | null
          registration_number: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          slug: string | null
          state: string | null
          status: Database["public"]["Enums"]["property_status"]
          submitted_at: string | null
          timezone: string
          unpublished_at: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "properties"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_unit: {
        Args: { p_patch: Json; p_unit_id: string }
        Returns: {
          base_nightly_minor: number
          bathrooms: number
          bed_configuration: Json
          bedrooms: number
          beds: number
          children_stay_free: boolean
          cleaning_fee_minor: number
          created_at: string
          extra_guest_after: number | null
          extra_guest_fee_minor: number | null
          id: string
          is_active: boolean
          max_adults: number
          max_children: number
          max_infants: number
          max_occupancy: number
          monthly_discount_pct: number
          name: string
          property_id: string
          security_deposit_minor: number
          single_guest_discount_pct: number
          size_sqm: number | null
          sort_order: number
          unit_type: string
          updated_at: string
          weekend_nightly_minor: number | null
          weekly_discount_pct: number
        }
        SetofOptions: {
          from: "*"
          to: "units"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      updategeometrysrid: {
        Args: {
          catalogn_name: string
          column_name: string
          new_srid_in: number
          schema_name: string
          table_name: string
        }
        Returns: string
      }
      upsert_amenity: {
        Args: {
          p_group_key: string
          p_icon?: string
          p_is_active?: boolean
          p_is_filterable?: boolean
          p_is_highlight?: boolean
          p_key: string
          p_name: string
        }
        Returns: {
          group_key: string
          icon: string | null
          id: string
          is_active: boolean
          is_filterable: boolean
          is_highlight: boolean
          key: string
          name: string
          sort_order: number
        }
        SetofOptions: {
          from: "*"
          to: "amenities"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      upsert_property_type: {
        Args: {
          p_category: string
          p_description?: string
          p_icon?: string
          p_is_active?: boolean
          p_key: string
          p_name: string
        }
        Returns: {
          category: string
          description: string | null
          icon: string | null
          id: string
          is_active: boolean
          key: string
          name: string
          sort_order: number
        }
        SetofOptions: {
          from: "*"
          to: "property_types"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      account_status: "active" | "suspended" | "pending_deletion" | "deleted"
      booking_mode: "instant" | "request"
      booking_status:
        | "hold"
        | "pending_host"
        | "pending_payment"
        | "confirmed"
        | "in_stay"
        | "completed"
        | "cancelled_guest"
        | "cancelled_host"
        | "cancelled_admin"
        | "expired"
        | "declined"
        | "no_show"
      cancellation_tier:
        | "flexible"
        | "moderate"
        | "firm"
        | "strict"
        | "non_refundable"
        | "custom"
      dispute_status:
        | "open"
        | "under_review"
        | "resolved_guest"
        | "resolved_host"
        | "split"
        | "escalated"
        | "closed"
      ledger_direction: "debit" | "credit"
      moderation_decision: "approved" | "changes_requested" | "rejected"
      notification_channel: "in_app" | "email" | "push" | "sms"
      payment_status:
        | "requires_payment"
        | "requires_action"
        | "processing"
        | "succeeded"
        | "partially_refunded"
        | "refunded"
        | "failed"
        | "disputed"
      payout_status:
        | "scheduled"
        | "on_hold"
        | "processing"
        | "paid"
        | "failed"
        | "reversed"
      property_status:
        | "draft"
        | "pending_review"
        | "changes_requested"
        | "approved"
        | "published"
        | "unpublished"
        | "suspended"
        | "archived"
      review_status: "pending" | "published" | "hidden" | "removed"
      review_type: "guest_to_host" | "host_to_guest"
      support_priority: "normal" | "urgent"
      support_status:
        | "open"
        | "in_progress"
        | "waiting_reply"
        | "resolved"
        | "closed"
      thread_context: "inquiry" | "booking" | "support" | "dispute"
      transfer_claim_status: "pending" | "verified" | "rejected"
      user_role:
        | "guest"
        | "host"
        | "admin_support"
        | "admin_moderator"
        | "admin_finance"
        | "admin_super"
      verification_status:
        | "unverified"
        | "pending"
        | "verified"
        | "rejected"
        | "expired"
    }
    CompositeTypes: {
      geometry_dump: {
        path: number[] | null
        geom: unknown
      }
      valid_detail: {
        valid: boolean | null
        reason: string | null
        location: unknown
      }
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      account_status: ["active", "suspended", "pending_deletion", "deleted"],
      booking_mode: ["instant", "request"],
      booking_status: [
        "hold",
        "pending_host",
        "pending_payment",
        "confirmed",
        "in_stay",
        "completed",
        "cancelled_guest",
        "cancelled_host",
        "cancelled_admin",
        "expired",
        "declined",
        "no_show",
      ],
      cancellation_tier: [
        "flexible",
        "moderate",
        "firm",
        "strict",
        "non_refundable",
        "custom",
      ],
      dispute_status: [
        "open",
        "under_review",
        "resolved_guest",
        "resolved_host",
        "split",
        "escalated",
        "closed",
      ],
      ledger_direction: ["debit", "credit"],
      moderation_decision: ["approved", "changes_requested", "rejected"],
      notification_channel: ["in_app", "email", "push", "sms"],
      payment_status: [
        "requires_payment",
        "requires_action",
        "processing",
        "succeeded",
        "partially_refunded",
        "refunded",
        "failed",
        "disputed",
      ],
      payout_status: [
        "scheduled",
        "on_hold",
        "processing",
        "paid",
        "failed",
        "reversed",
      ],
      property_status: [
        "draft",
        "pending_review",
        "changes_requested",
        "approved",
        "published",
        "unpublished",
        "suspended",
        "archived",
      ],
      review_status: ["pending", "published", "hidden", "removed"],
      review_type: ["guest_to_host", "host_to_guest"],
      support_priority: ["normal", "urgent"],
      support_status: [
        "open",
        "in_progress",
        "waiting_reply",
        "resolved",
        "closed",
      ],
      thread_context: ["inquiry", "booking", "support", "dispute"],
      transfer_claim_status: ["pending", "verified", "rejected"],
      user_role: [
        "guest",
        "host",
        "admin_support",
        "admin_moderator",
        "admin_finance",
        "admin_super",
      ],
      verification_status: [
        "unverified",
        "pending",
        "verified",
        "rejected",
        "expired",
      ],
    },
  },
} as const
