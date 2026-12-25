export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_alerts: {
        Row: {
          created_at: string
          detail: string
          id: string
          kind: string
          reference: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
        }
        Insert: {
          created_at?: string
          detail: string
          id?: string
          kind: string
          reference: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          created_at?: string
          detail?: string
          id?: string
          kind?: string
          reference?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_alerts_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      application_samples: {
        Row: {
          application_id: string
          caption: string | null
          position: number
          url: string
        }
        Insert: {
          application_id: string
          caption?: string | null
          position: number
          url: string
        }
        Update: {
          application_id?: string
          caption?: string | null
          position?: number
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "application_samples_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
        ]
      }
      applications: {
        Row: {
          campaign_id: string
          created_at: string
          creator_id: string
          decision_note: string | null
          id: string
          note: string | null
          proposed_cpc_kobo: number | null
          proposed_price_kobo: number | null
          status: Database["public"]["Enums"]["application_status"]
          updated_at: string
        }
        Insert: {
          campaign_id: string
          created_at?: string
          creator_id: string
          decision_note?: string | null
          id?: string
          note?: string | null
          proposed_cpc_kobo?: number | null
          proposed_price_kobo?: number | null
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          creator_id?: string
          decision_note?: string | null
          id?: string
          note?: string | null
          proposed_cpc_kobo?: number | null
          proposed_price_kobo?: number | null
          status?: Database["public"]["Enums"]["application_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "applications_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      audience_checks: {
        Row: {
          checked_by: string
          created_at: string
          follower_count: number
          handle: string
          id: string
          median_views: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          recent_views: number[]
          source: string
          user_id: string
        }
        Insert: {
          checked_by: string
          created_at?: string
          follower_count: number
          handle: string
          id?: string
          median_views?: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          recent_views: number[]
          source?: string
          user_id: string
        }
        Update: {
          checked_by?: string
          created_at?: string
          follower_count?: number
          handle?: string
          id?: string
          median_views?: number | null
          platform?: Database["public"]["Enums"]["social_platform"]
          recent_views?: number[]
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audience_checks_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audience_checks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "audience_checks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      audience_cutoffs: {
        Row: {
          min_views_bps: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          min_views_bps?: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          min_views_bps?: number | null
          platform?: Database["public"]["Enums"]["social_platform"]
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audience_cutoffs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      audience_recheck_requests: {
        Row: {
          check_id: string | null
          created_at: string
          finished_at: string | null
          handle: string
          id: string
          platform: Database["public"]["Enums"]["social_platform"]
          status: string
          user_id: string
        }
        Insert: {
          check_id?: string | null
          created_at?: string
          finished_at?: string | null
          handle: string
          id?: string
          platform: Database["public"]["Enums"]["social_platform"]
          status?: string
          user_id: string
        }
        Update: {
          check_id?: string | null
          created_at?: string
          finished_at?: string | null
          handle?: string
          id?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audience_recheck_requests_check_id_fkey"
            columns: ["check_id"]
            isOneToOne: false
            referencedRelation: "audience_checks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audience_recheck_requests_check_id_fkey"
            columns: ["check_id"]
            isOneToOne: false
            referencedRelation: "creator_audience"
            referencedColumns: ["check_id"]
          },
          {
            foreignKeyName: "audience_recheck_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "audience_recheck_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      bank_accounts: {
        Row: {
          account_name: string
          bank_code: string
          bank_name: string
          created_at: string
          id: string
          last4: string
          recipient_code: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_name: string
          bank_code: string
          bank_name: string
          created_at?: string
          id?: string
          last4: string
          recipient_code: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_name?: string
          bank_code?: string
          bank_name?: string
          created_at?: string
          id?: string
          last4?: string
          recipient_code?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      business_domains: {
        Row: {
          checked_at: string | null
          created_at: string
          domain: string
          id: string
          token: string
          user_id: string
          verified_at: string | null
        }
        Insert: {
          checked_at?: string | null
          created_at?: string
          domain: string
          id?: string
          token?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          checked_at?: string | null
          created_at?: string
          domain?: string
          id?: string
          token?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_domains_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      business_profiles: {
        Row: {
          business_name: string
          city: string
          contact_name: string
          created_at: string
          logo_path: string | null
          state: string
          updated_at: string
          user_id: string
        }
        Insert: {
          business_name: string
          city: string
          contact_name: string
          created_at?: string
          logo_path?: string | null
          state: string
          updated_at?: string
          user_id: string
        }
        Update: {
          business_name?: string
          city?: string
          contact_name?: string
          created_at?: string
          logo_path?: string | null
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_checkpoints: {
        Row: {
          campaign_id: string
          due_on: string
          id: string
          seq: number
        }
        Insert: {
          campaign_id: string
          due_on: string
          id?: string
          seq: number
        }
        Update: {
          campaign_id?: string
          due_on?: string
          id?: string
          seq?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_checkpoints_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_deliverables: {
        Row: {
          campaign_id: string
          kind: Database["public"]["Enums"]["deliverable_kind"]
          platform: Database["public"]["Enums"]["social_platform"]
          position: number
          quantity: number
        }
        Insert: {
          campaign_id: string
          kind: Database["public"]["Enums"]["deliverable_kind"]
          platform: Database["public"]["Enums"]["social_platform"]
          position: number
          quantity: number
        }
        Update: {
          campaign_id?: string
          kind?: Database["public"]["Enums"]["deliverable_kind"]
          platform?: Database["public"]["Enums"]["social_platform"]
          position?: number
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "campaign_deliverables_campaign_id_platform_fkey"
            columns: ["campaign_id", "platform"]
            isOneToOne: false
            referencedRelation: "campaign_platforms"
            referencedColumns: ["campaign_id", "platform"]
          },
        ]
      }
      campaign_files: {
        Row: {
          bytes: number | null
          campaign_id: string | null
          created_at: string
          expiry_notified_at: string | null
          id: string
          kind: string
          name: string | null
          owner_id: string
          pages: number | null
          path: string
          position: number | null
          removed_at: string | null
          state: string
        }
        Insert: {
          bytes?: number | null
          campaign_id?: string | null
          created_at?: string
          expiry_notified_at?: string | null
          id?: string
          kind: string
          name?: string | null
          owner_id: string
          pages?: number | null
          path: string
          position?: number | null
          removed_at?: string | null
          state: string
        }
        Update: {
          bytes?: number | null
          campaign_id?: string | null
          created_at?: string
          expiry_notified_at?: string | null
          id?: string
          kind?: string
          name?: string | null
          owner_id?: string
          pages?: number | null
          path?: string
          position?: number | null
          removed_at?: string | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_files_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_files_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_links: {
        Row: {
          campaign_id: string
          id: string
          label: string | null
          position: number
          url: string
        }
        Insert: {
          campaign_id: string
          id?: string
          label?: string | null
          position: number
          url: string
        }
        Update: {
          campaign_id?: string
          id?: string
          label?: string | null
          position?: number
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_links_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_platforms: {
        Row: {
          campaign_id: string
          min_followers: Database["public"]["Enums"]["follower_range"] | null
          platform: Database["public"]["Enums"]["social_platform"]
        }
        Insert: {
          campaign_id: string
          min_followers?: Database["public"]["Enums"]["follower_range"] | null
          platform: Database["public"]["Enums"]["social_platform"]
        }
        Update: {
          campaign_id?: string
          min_followers?: Database["public"]["Enums"]["follower_range"] | null
          platform?: Database["public"]["Enums"]["social_platform"]
        }
        Relationships: [
          {
            foreignKeyName: "campaign_platforms_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_reports: {
        Row: {
          campaign_id: string
          created_at: string
          details: string | null
          id: string
          reason: Database["public"]["Enums"]["campaign_report_reason"]
          reporter_user_id: string | null
          resolved_at: string | null
          resolved_by: string | null
        }
        Insert: {
          campaign_id: string
          created_at?: string
          details?: string | null
          id?: string
          reason: Database["public"]["Enums"]["campaign_report_reason"]
          reporter_user_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          details?: string | null
          id?: string
          reason?: Database["public"]["Enums"]["campaign_report_reason"]
          reporter_user_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_reports_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_reports_reporter_user_id_fkey"
            columns: ["reporter_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_revisions: {
        Row: {
          brief: string
          campaign_id: string
          created_at: string
          guidelines: string | null
          id: string
          title: string
          while_live: boolean
        }
        Insert: {
          brief: string
          campaign_id: string
          created_at?: string
          guidelines?: string | null
          id?: string
          title: string
          while_live?: boolean
        }
        Update: {
          brief?: string
          campaign_id?: string
          created_at?: string
          guidelines?: string | null
          id?: string
          title?: string
          while_live?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "campaign_revisions_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          applications_close_on: string
          approved_at: string | null
          approved_by: string | null
          blocked_channels: string[]
          brief: string
          business_id: string
          campaign_type: string
          checkpoint_evidence: string[] | null
          checkpoint_interval_days: number | null
          checkpoints_enabled: boolean
          closed_at: string | null
          content_style: string | null
          cpc_kobo: number | null
          created_at: string
          deliver_by: string
          destination_url: string | null
          drafts_required: boolean
          ends_on: string | null
          final_requirements: string[]
          guidelines: string | null
          id: string
          min_cpc_kobo: number | null
          niches: string[]
          payment_model: Database["public"]["Enums"]["payment_model"]
          places: number
          post_from: string | null
          price_kobo: number | null
          published_at: string | null
          removed_reason: string | null
          review_note: string | null
          source: string
          states: unknown[]
          status: Database["public"]["Enums"]["campaign_status"]
          submitted_at: string | null
          title: string
          updated_at: string
          utm_tags: boolean
          verified_only: boolean
          views_fit_only: boolean
        }
        Insert: {
          applications_close_on: string
          approved_at?: string | null
          approved_by?: string | null
          blocked_channels?: string[]
          brief: string
          business_id: string
          campaign_type?: string
          checkpoint_evidence?: string[] | null
          checkpoint_interval_days?: number | null
          checkpoints_enabled?: boolean
          closed_at?: string | null
          content_style?: string | null
          cpc_kobo?: number | null
          created_at?: string
          deliver_by: string
          destination_url?: string | null
          drafts_required?: boolean
          ends_on?: string | null
          final_requirements?: string[]
          guidelines?: string | null
          id?: string
          min_cpc_kobo?: number | null
          niches?: string[]
          payment_model?: Database["public"]["Enums"]["payment_model"]
          places: number
          post_from?: string | null
          price_kobo?: number | null
          published_at?: string | null
          removed_reason?: string | null
          review_note?: string | null
          source?: string
          states?: unknown[]
          status?: Database["public"]["Enums"]["campaign_status"]
          submitted_at?: string | null
          title: string
          updated_at?: string
          utm_tags?: boolean
          verified_only?: boolean
          views_fit_only?: boolean
        }
        Update: {
          applications_close_on?: string
          approved_at?: string | null
          approved_by?: string | null
          blocked_channels?: string[]
          brief?: string
          business_id?: string
          campaign_type?: string
          checkpoint_evidence?: string[] | null
          checkpoint_interval_days?: number | null
          checkpoints_enabled?: boolean
          closed_at?: string | null
          content_style?: string | null
          cpc_kobo?: number | null
          created_at?: string
          deliver_by?: string
          destination_url?: string | null
          drafts_required?: boolean
          ends_on?: string | null
          final_requirements?: string[]
          guidelines?: string | null
          id?: string
          min_cpc_kobo?: number | null
          niches?: string[]
          payment_model?: Database["public"]["Enums"]["payment_model"]
          places?: number
          post_from?: string | null
          price_kobo?: number | null
          published_at?: string | null
          removed_reason?: string | null
          review_note?: string | null
          source?: string
          states?: unknown[]
          status?: Database["public"]["Enums"]["campaign_status"]
          submitted_at?: string | null
          title?: string
          updated_at?: string
          utm_tags?: boolean
          verified_only?: boolean
          views_fit_only?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaigns_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      checkpoint_events: {
        Row: {
          actor: string | null
          created_at: string
          detail: Json
          engagement_id: string
          event: string
          hire_checkpoint_id: string | null
          id: string
        }
        Insert: {
          actor?: string | null
          created_at?: string
          detail?: Json
          engagement_id: string
          event: string
          hire_checkpoint_id?: string | null
          id?: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          detail?: Json
          engagement_id?: string
          event?: string
          hire_checkpoint_id?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkpoint_events_actor_fkey"
            columns: ["actor"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkpoint_events_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkpoint_events_hire_checkpoint_id_fkey"
            columns: ["hire_checkpoint_id"]
            isOneToOne: false
            referencedRelation: "hire_checkpoints"
            referencedColumns: ["id"]
          },
        ]
      }
      checkpoint_evidence: {
        Row: {
          author_id: string
          captured_on: string | null
          confirmed_brief: boolean | null
          confirmed_started: boolean | null
          created_at: string
          engagement_id: string
          hire_checkpoint_id: string
          id: string
          late: boolean
          links: string[]
          metrics: Json | null
          note: string | null
          period_from: string | null
          period_to: string | null
        }
        Insert: {
          author_id: string
          captured_on?: string | null
          confirmed_brief?: boolean | null
          confirmed_started?: boolean | null
          created_at?: string
          engagement_id: string
          hire_checkpoint_id: string
          id?: string
          late?: boolean
          links?: string[]
          metrics?: Json | null
          note?: string | null
          period_from?: string | null
          period_to?: string | null
        }
        Update: {
          author_id?: string
          captured_on?: string | null
          confirmed_brief?: boolean | null
          confirmed_started?: boolean | null
          created_at?: string
          engagement_id?: string
          hire_checkpoint_id?: string
          id?: string
          late?: boolean
          links?: string[]
          metrics?: Json | null
          note?: string | null
          period_from?: string | null
          period_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checkpoint_evidence_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkpoint_evidence_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkpoint_evidence_hire_checkpoint_id_fkey"
            columns: ["hire_checkpoint_id"]
            isOneToOne: false
            referencedRelation: "hire_checkpoints"
            referencedColumns: ["id"]
          },
        ]
      }
      click_prices: {
        Row: {
          min_kobo: number
          niche_slug: string | null
          suggested_kobo: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          min_kobo: number
          niche_slug?: string | null
          suggested_kobo: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          min_kobo?: number
          niche_slug?: string | null
          suggested_kobo?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "click_prices_niche_slug_fkey"
            columns: ["niche_slug"]
            isOneToOne: false
            referencedRelation: "niches"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "click_prices_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      click_proofs: {
        Row: {
          author_id: string
          created_at: string
          engagement_id: string
          id: string
          links: string[]
          note: string | null
        }
        Insert: {
          author_id: string
          created_at?: string
          engagement_id: string
          id?: string
          links?: string[]
          note?: string | null
        }
        Update: {
          author_id?: string
          created_at?: string
          engagement_id?: string
          id?: string
          links?: string[]
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "click_proofs_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "click_proofs_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_reads: {
        Row: {
          conversation_id: string
          last_read_at: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          last_read_at?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          last_read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_reads_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          application_id: string | null
          business_id: string
          created_at: string
          creator_id: string
          id: string
          last_message_at: string | null
        }
        Insert: {
          application_id?: string | null
          business_id: string
          created_at?: string
          creator_id: string
          id?: string
          last_message_at?: string | null
        }
        Update: {
          application_id?: string | null
          business_id?: string
          created_at?: string
          creator_id?: string
          id?: string
          last_message_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_statements: {
        Row: {
          author_id: string
          body: string
          created_at: string
          dispute_id: string
          id: string
          links: string[]
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          dispute_id: string
          id?: string
          links?: string[]
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          dispute_id?: string
          id?: string
          links?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "dispute_statements_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_statements_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      disputes: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          decision_reason: string | null
          engagement_id: string
          id: string
          opened_at: string
          opened_by: string
          opened_from: Database["public"]["Enums"]["engagement_status"]
          outcome: string | null
          reason: string
          status: string
        }
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          decision_reason?: string | null
          engagement_id: string
          id?: string
          opened_at?: string
          opened_by: string
          opened_from: Database["public"]["Enums"]["engagement_status"]
          outcome?: string | null
          reason: string
          status?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          decision_reason?: string | null
          engagement_id?: string
          id?: string
          opened_at?: string
          opened_by?: string
          opened_from?: Database["public"]["Enums"]["engagement_status"]
          outcome?: string | null
          reason?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "disputes_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      engagements: {
        Row: {
          agreed_price_kobo: number
          application_id: string
          approved_at: string
          business_fee_kobo: number | null
          business_id: string
          campaign_id: string
          cancel_fee_notice_seen_at: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          click_hold_notified_at: string | null
          clicks_stopped_at: string | null
          cpc_kobo: number | null
          creator_fee_bps: number | null
          creator_id: string
          creator_min_fee_kobo: number | null
          fee_config_id: string | null
          funded_at: string | null
          id: string
          pay_by: string
          refunded_kobo: number | null
          released_kobo: number | null
          settle_outcome: string | null
          settled_at: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["engagement_status"]
          updated_at: string
        }
        Insert: {
          agreed_price_kobo: number
          application_id: string
          approved_at?: string
          business_fee_kobo?: number | null
          business_id: string
          campaign_id: string
          cancel_fee_notice_seen_at?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          click_hold_notified_at?: string | null
          clicks_stopped_at?: string | null
          cpc_kobo?: number | null
          creator_fee_bps?: number | null
          creator_id: string
          creator_min_fee_kobo?: number | null
          fee_config_id?: string | null
          funded_at?: string | null
          id?: string
          pay_by: string
          refunded_kobo?: number | null
          released_kobo?: number | null
          settle_outcome?: string | null
          settled_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["engagement_status"]
          updated_at?: string
        }
        Update: {
          agreed_price_kobo?: number
          application_id?: string
          approved_at?: string
          business_fee_kobo?: number | null
          business_id?: string
          campaign_id?: string
          cancel_fee_notice_seen_at?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          click_hold_notified_at?: string | null
          clicks_stopped_at?: string | null
          cpc_kobo?: number | null
          creator_fee_bps?: number | null
          creator_id?: string
          creator_min_fee_kobo?: number | null
          fee_config_id?: string | null
          funded_at?: string | null
          id?: string
          pay_by?: string
          refunded_kobo?: number | null
          released_kobo?: number | null
          settle_outcome?: string | null
          settled_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["engagement_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "engagements_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engagements_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engagements_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engagements_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engagements_fee_config_id_fkey"
            columns: ["fee_config_id"]
            isOneToOne: false
            referencedRelation: "fee_config"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_config: {
        Row: {
          business_fee_bps: number
          created_at: string
          creator_fee_bps: number
          hype_early_release_bps: number
          hype_fee_bps: number
          hype_hold_days: number
          hype_max_kobo: number
          hype_min_kobo: number
          id: string
          min_fee_kobo: number
          min_payout_kobo: number
          paystack_rate: Json
          transfer_fee_tiers: Json
          transfer_stamp_duty_from_kobo: number
          transfer_stamp_duty_kobo: number
        }
        Insert: {
          business_fee_bps: number
          created_at?: string
          creator_fee_bps: number
          hype_early_release_bps?: number
          hype_fee_bps?: number
          hype_hold_days?: number
          hype_max_kobo?: number
          hype_min_kobo?: number
          id?: string
          min_fee_kobo: number
          min_payout_kobo: number
          paystack_rate: Json
          transfer_fee_tiers: Json
          transfer_stamp_duty_from_kobo: number
          transfer_stamp_duty_kobo: number
        }
        Update: {
          business_fee_bps?: number
          created_at?: string
          creator_fee_bps?: number
          hype_early_release_bps?: number
          hype_fee_bps?: number
          hype_hold_days?: number
          hype_max_kobo?: number
          hype_min_kobo?: number
          id?: string
          min_fee_kobo?: number
          min_payout_kobo?: number
          paystack_rate?: Json
          transfer_fee_tiers?: Json
          transfer_stamp_duty_from_kobo?: number
          transfer_stamp_duty_kobo?: number
        }
        Relationships: []
      }
      feedback_requests: {
        Row: {
          admin_note: string | null
          created_at: string
          details: string
          duplicate_of: string | null
          id: string
          kind: string
          number: number
          shipped_at: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_note?: string | null
          created_at?: string
          details: string
          duplicate_of?: string | null
          id?: string
          kind: string
          number?: never
          shipped_at?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_note?: string | null
          created_at?: string
          details?: string
          duplicate_of?: string | null
          id?: string
          kind?: string
          number?: never
          shipped_at?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_requests_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "feedback_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      handle_reservations: {
        Row: {
          email: string
          expires_at: string
          handle: string
        }
        Insert: {
          email: string
          expires_at: string
          handle: string
        }
        Update: {
          email?: string
          expires_at?: string
          handle?: string
        }
        Relationships: []
      }
      hire_checkpoints: {
        Row: {
          campaign_checkpoint_id: string | null
          created_at: string
          due_at: string
          engagement_id: string
          evidence_at: string | null
          id: string
          kind: string
          skip_reason: string | null
          status: string
        }
        Insert: {
          campaign_checkpoint_id?: string | null
          created_at?: string
          due_at: string
          engagement_id: string
          evidence_at?: string | null
          id?: string
          kind: string
          skip_reason?: string | null
          status: string
        }
        Update: {
          campaign_checkpoint_id?: string | null
          created_at?: string
          due_at?: string
          engagement_id?: string
          evidence_at?: string | null
          id?: string
          kind?: string
          skip_reason?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hire_checkpoints_campaign_checkpoint_id_fkey"
            columns: ["campaign_checkpoint_id"]
            isOneToOne: false
            referencedRelation: "campaign_checkpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_checkpoints_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      hire_ratings: {
        Row: {
          comment: string | null
          created_at: string
          engagement_id: string
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: string
          rated_id: string
          rater_id: string
          rater_role: Database["public"]["Enums"]["user_role"]
          replied_at: string | null
          reply: string | null
          reveal_notified_at: string | null
          stars: number
          updated_at: string
        }
        Insert: {
          comment?: string | null
          created_at?: string
          engagement_id: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          rated_id: string
          rater_id: string
          rater_role: Database["public"]["Enums"]["user_role"]
          replied_at?: string | null
          reply?: string | null
          reveal_notified_at?: string | null
          stars: number
          updated_at?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          engagement_id?: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          rated_id?: string
          rater_id?: string
          rater_role?: Database["public"]["Enums"]["user_role"]
          replied_at?: string | null
          reply?: string | null
          reveal_notified_at?: string | null
          stars?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hire_ratings_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_ratings_hidden_by_fkey"
            columns: ["hidden_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_ratings_rated_id_fkey"
            columns: ["rated_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_ratings_rater_id_fkey"
            columns: ["rater_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      home_creator_picks: {
        Row: {
          picked_at: string
          picked_by: string
          position: number
          user_id: string
        }
        Insert: {
          picked_at?: string
          picked_by: string
          position: number
          user_id: string
        }
        Update: {
          picked_at?: string
          picked_by?: string
          position?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "home_creator_picks_picked_by_fkey"
            columns: ["picked_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "home_creator_picks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "home_creator_picks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      hub_daily_visits: {
        Row: {
          day: string
          user_id: string
          visitor_hash: string
        }
        Insert: {
          day: string
          user_id: string
          visitor_hash: string
        }
        Update: {
          day?: string
          user_id?: string
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_daily_visits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_link_clicks: {
        Row: {
          day: string
          link_id: string
          visitor_hash: string
        }
        Insert: {
          day: string
          link_id: string
          visitor_hash: string
        }
        Update: {
          day?: string
          link_id?: string
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_link_clicks_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "hub_links"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_link_thumbnails: {
        Row: {
          checked_at: string
          link_id: string
          url: string
          version: number | null
        }
        Insert: {
          checked_at?: string
          link_id: string
          url: string
          version?: number | null
        }
        Update: {
          checked_at?: string
          link_id?: string
          url?: string
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "hub_link_thumbnails_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: true
            referencedRelation: "hub_links"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_links: {
        Row: {
          created_at: string
          featured: boolean
          id: string
          position: number
          title: string
          url: string
          user_id: string
        }
        Insert: {
          created_at?: string
          featured?: boolean
          id?: string
          position: number
          title: string
          url: string
          user_id: string
        }
        Update: {
          created_at?: string
          featured?: boolean
          id?: string
          position?: number
          title?: string
          url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "hub_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      hub_social_links: {
        Row: {
          platform: string
          url: string
          user_id: string
        }
        Insert: {
          platform: string
          url: string
          user_id: string
        }
        Update: {
          platform?: string
          url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hub_social_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "hub_social_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      hypes: {
        Row: {
          amount_kobo: number
          anonymous: boolean
          charge_kobo: number
          clears_at: string | null
          created_at: string
          creator_id: string
          disputed_at: string | null
          email: string
          fee_config_id: string
          fee_kobo: number
          hidden_from_supporters: boolean
          id: string
          message: string | null
          net_kobo: number
          paid_at: string | null
          receipt_sent_at: string | null
          reference: string
          release_group_id: string | null
          reversed_at: string | null
          status: Database["public"]["Enums"]["hype_status"]
          supporter_name: string | null
          total_kobo: number
        }
        Insert: {
          amount_kobo: number
          anonymous: boolean
          charge_kobo: number
          clears_at?: string | null
          created_at?: string
          creator_id: string
          disputed_at?: string | null
          email: string
          fee_config_id: string
          fee_kobo: number
          hidden_from_supporters?: boolean
          id?: string
          message?: string | null
          net_kobo: number
          paid_at?: string | null
          receipt_sent_at?: string | null
          reference: string
          release_group_id?: string | null
          reversed_at?: string | null
          status?: Database["public"]["Enums"]["hype_status"]
          supporter_name?: string | null
          total_kobo: number
        }
        Update: {
          amount_kobo?: number
          anonymous?: boolean
          charge_kobo?: number
          clears_at?: string | null
          created_at?: string
          creator_id?: string
          disputed_at?: string | null
          email?: string
          fee_config_id?: string
          fee_kobo?: number
          hidden_from_supporters?: boolean
          id?: string
          message?: string | null
          net_kobo?: number
          paid_at?: string | null
          receipt_sent_at?: string | null
          reference?: string
          release_group_id?: string | null
          reversed_at?: string | null
          status?: Database["public"]["Enums"]["hype_status"]
          supporter_name?: string | null
          total_kobo?: number
        }
        Relationships: [
          {
            foreignKeyName: "hypes_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hypes_fee_config_id_fkey"
            columns: ["fee_config_id"]
            isOneToOne: false
            referencedRelation: "fee_config"
            referencedColumns: ["id"]
          },
        ]
      }
      identity_checks: {
        Row: {
          cac_cache: Json | null
          cac_cached_at: string | null
          company_name_on_record: string | null
          company_type: string | null
          counted: boolean
          created_at: string
          date_of_birth: string | null
          decided_at: string | null
          directors: Json | null
          directors_fetched_at: string | null
          failure_detail: string | null
          failure_reason: string | null
          id: string
          id_fingerprint: string | null
          id_last3: string | null
          kind: string
          legal_name_entered: string
          legal_name_on_record: string | null
          provider: string
          provider_session_id: string | null
          reference: string
          registration_number: string | null
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          cac_cache?: Json | null
          cac_cached_at?: string | null
          company_name_on_record?: string | null
          company_type?: string | null
          counted?: boolean
          created_at?: string
          date_of_birth?: string | null
          decided_at?: string | null
          directors?: Json | null
          directors_fetched_at?: string | null
          failure_detail?: string | null
          failure_reason?: string | null
          id?: string
          id_fingerprint?: string | null
          id_last3?: string | null
          kind: string
          legal_name_entered: string
          legal_name_on_record?: string | null
          provider?: string
          provider_session_id?: string | null
          reference: string
          registration_number?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          cac_cache?: Json | null
          cac_cached_at?: string | null
          company_name_on_record?: string | null
          company_type?: string | null
          counted?: boolean
          created_at?: string
          date_of_birth?: string | null
          decided_at?: string | null
          directors?: Json | null
          directors_fetched_at?: string | null
          failure_detail?: string | null
          failure_reason?: string | null
          id?: string
          id_fingerprint?: string | null
          id_last3?: string | null
          kind?: string
          legal_name_entered?: string
          legal_name_on_record?: string | null
          provider?: string
          provider_session_id?: string | null
          reference?: string
          registration_number?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "identity_checks_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_checks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      identity_events: {
        Row: {
          event_key: string
          received_at: string
        }
        Insert: {
          event_key: string
          received_at?: string
        }
        Update: {
          event_key?: string
          received_at?: string
        }
        Relationships: []
      }
      identity_retry_grants: {
        Row: {
          created_at: string
          granted_by: string
          id: string
          reason: string
          user_id: string
        }
        Insert: {
          created_at?: string
          granted_by: string
          id?: string
          reason: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string
          id?: string
          reason?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "identity_retry_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_retry_grants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      identity_settings: {
        Row: {
          checks_required: boolean
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          checks_required?: boolean
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          checks_required?: boolean
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "identity_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      influencer_platforms: {
        Row: {
          created_at: string
          follower_range: Database["public"]["Enums"]["follower_range"]
          followers_updated_at: string
          handle: string
          platform: Database["public"]["Enums"]["social_platform"]
          show_on_hub: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          follower_range: Database["public"]["Enums"]["follower_range"]
          followers_updated_at?: string
          handle: string
          platform: Database["public"]["Enums"]["social_platform"]
          show_on_hub?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          follower_range?: Database["public"]["Enums"]["follower_range"]
          followers_updated_at?: string
          handle?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          show_on_hub?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "influencer_platforms_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "influencer_platforms_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      influencer_profiles: {
        Row: {
          allow_indexing: boolean
          bio: string | null
          city: string
          cover_version: number | null
          created_at: string
          display_name: string
          handle_change_available: boolean
          handle_change_used_at: string | null
          hidden_at: string | null
          hidden_reason: string | null
          hub_accent: Database["public"]["Enums"]["hub_accent"]
          hub_background_version: number | null
          hub_colour_background: string | null
          hub_colour_button: string | null
          hub_colour_button_text: string | null
          hub_colour_text: string | null
          hub_published: boolean
          hub_sections: string[]
          hub_theme: Database["public"]["Enums"]["hub_theme"]
          hub_work_links: boolean
          hub_work_title: string | null
          hype_early_release_blocked_at: string | null
          hype_early_release_blocked_reason: string | null
          hype_enabled: boolean
          media_key: string
          niches: string[]
          photo_version: number | null
          published: boolean
          slug: string | null
          starting_rate_kobo: number | null
          state: string
          updated_at: string
          user_id: string
        }
        Insert: {
          allow_indexing?: boolean
          bio?: string | null
          city: string
          cover_version?: number | null
          created_at?: string
          display_name: string
          handle_change_available?: boolean
          handle_change_used_at?: string | null
          hidden_at?: string | null
          hidden_reason?: string | null
          hub_accent?: Database["public"]["Enums"]["hub_accent"]
          hub_background_version?: number | null
          hub_colour_background?: string | null
          hub_colour_button?: string | null
          hub_colour_button_text?: string | null
          hub_colour_text?: string | null
          hub_published?: boolean
          hub_sections?: string[]
          hub_theme?: Database["public"]["Enums"]["hub_theme"]
          hub_work_links?: boolean
          hub_work_title?: string | null
          hype_early_release_blocked_at?: string | null
          hype_early_release_blocked_reason?: string | null
          hype_enabled?: boolean
          media_key?: string
          niches?: string[]
          photo_version?: number | null
          published?: boolean
          slug?: string | null
          starting_rate_kobo?: number | null
          state: string
          updated_at?: string
          user_id: string
        }
        Update: {
          allow_indexing?: boolean
          bio?: string | null
          city?: string
          cover_version?: number | null
          created_at?: string
          display_name?: string
          handle_change_available?: boolean
          handle_change_used_at?: string | null
          hidden_at?: string | null
          hidden_reason?: string | null
          hub_accent?: Database["public"]["Enums"]["hub_accent"]
          hub_background_version?: number | null
          hub_colour_background?: string | null
          hub_colour_button?: string | null
          hub_colour_button_text?: string | null
          hub_colour_text?: string | null
          hub_published?: boolean
          hub_sections?: string[]
          hub_theme?: Database["public"]["Enums"]["hub_theme"]
          hub_work_links?: boolean
          hub_work_title?: string | null
          hype_early_release_blocked_at?: string | null
          hype_early_release_blocked_reason?: string | null
          hype_enabled?: boolean
          media_key?: string
          niches?: string[]
          photo_version?: number | null
          published?: boolean
          slug?: string | null
          starting_rate_kobo?: number | null
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "influencer_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_corrections: {
        Row: {
          amount_kobo: number
          cash_kobo: number
          created_at: string
          created_by: string
          group_id: string
          id: string
          kind: string
          payout_id: string | null
          reason: string
          reference: string
          user_id: string
        }
        Insert: {
          amount_kobo: number
          cash_kobo: number
          created_at?: string
          created_by: string
          group_id: string
          id?: string
          kind: string
          payout_id?: string | null
          reason: string
          reference: string
          user_id: string
        }
        Update: {
          amount_kobo?: number
          cash_kobo?: number
          created_at?: string
          created_by?: string
          group_id?: string
          id?: string
          kind?: string
          payout_id?: string | null
          reason?: string
          reference?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_corrections_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_corrections_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_corrections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_entries: {
        Row: {
          account: string
          actor_user_id: string | null
          amount_kobo: number
          created_at: string
          engagement_id: string | null
          event_type: string
          fee_config_id: string
          group_id: string
          hype_id: string | null
          id: string
          owner_user_id: string | null
          payment_id: string | null
          payout_id: string | null
          paystack_reference: string | null
          reason: string | null
        }
        Insert: {
          account: string
          actor_user_id?: string | null
          amount_kobo: number
          created_at?: string
          engagement_id?: string | null
          event_type: string
          fee_config_id: string
          group_id: string
          hype_id?: string | null
          id?: string
          owner_user_id?: string | null
          payment_id?: string | null
          payout_id?: string | null
          paystack_reference?: string | null
          reason?: string | null
        }
        Update: {
          account?: string
          actor_user_id?: string | null
          amount_kobo?: number
          created_at?: string
          engagement_id?: string | null
          event_type?: string
          fee_config_id?: string
          group_id?: string
          hype_id?: string | null
          id?: string
          owner_user_id?: string | null
          payment_id?: string | null
          payout_id?: string | null
          paystack_reference?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledger_entries_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_fee_config_id_fkey"
            columns: ["fee_config_id"]
            isOneToOne: false
            referencedRelation: "fee_config"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_hype_fk"
            columns: ["hype_id"]
            isOneToOne: false
            referencedRelation: "hypes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_entries_payment_fk"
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
      link_clicks: {
        Row: {
          created_at: string
          filter_reason: string | null
          id: number
          is_billable: boolean
          link_id: string
          network_hash: string | null
          referrer_host: string | null
          source: string
          ua_hash: string | null
          visitor_hash: string
        }
        Insert: {
          created_at?: string
          filter_reason?: string | null
          id?: never
          is_billable: boolean
          link_id: string
          network_hash?: string | null
          referrer_host?: string | null
          source: string
          ua_hash?: string | null
          visitor_hash: string
        }
        Update: {
          created_at?: string
          filter_reason?: string | null
          id?: never
          is_billable?: boolean
          link_id?: string
          network_hash?: string | null
          referrer_host?: string | null
          source?: string
          ua_hash?: string | null
          visitor_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "link_clicks_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "tracked_links"
            referencedColumns: ["id"]
          },
        ]
      }
      link_scans: {
        Row: {
          provider: string
          scanned_at: string
          threats: string[]
          url: string
          verdict: string
        }
        Insert: {
          provider: string
          scanned_at?: string
          threats?: string[]
          url: string
          verdict: string
        }
        Update: {
          provider?: string
          scanned_at?: string
          threats?: string[]
          url?: string
          verdict?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          dedupe_key: string
          id: string
          sender_id: string
        }
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          dedupe_key: string
          id?: string
          sender_id: string
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          dedupe_key?: string
          id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_appeals: {
        Row: {
          answer: string | null
          created_at: string
          id: string
          message: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          answer?: string | null
          created_at?: string
          id?: string
          message: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          answer?: string | null
          created_at?: string
          id?: string
          message?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_appeals_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_appeals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_events: {
        Row: {
          actor_id: string | null
          created_at: string
          dedupe_key: string | null
          detail: string | null
          flag: string | null
          id: string
          kind: Database["public"]["Enums"]["moderation_event_kind"]
          reason: string | null
          strike_id: string | null
          user_id: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          detail?: string | null
          flag?: string | null
          id?: string
          kind: Database["public"]["Enums"]["moderation_event_kind"]
          reason?: string | null
          strike_id?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          detail?: string | null
          flag?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["moderation_event_kind"]
          reason?: string | null
          strike_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_events_strike_id_fkey"
            columns: ["strike_id"]
            isOneToOne: false
            referencedRelation: "moderation_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      niches: {
        Row: {
          created_at: string
          name: string
          slug: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          name: string
          slug: string
          sort_order: number
        }
        Update: {
          created_at?: string
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          email_applications: boolean
          email_campaigns: boolean
          email_hypes: boolean
          email_messages: boolean
          user_id: string
        }
        Insert: {
          email_applications?: boolean
          email_campaigns?: boolean
          email_hypes?: boolean
          email_messages?: boolean
          user_id: string
        }
        Update: {
          email_applications?: boolean
          email_campaigns?: boolean
          email_hypes?: boolean
          email_messages?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          data: Json
          email_attempts: number
          email_due_at: string | null
          emailed_at: string | null
          group_key: string | null
          id: string
          kind: Database["public"]["Enums"]["notification_kind"]
          occurred_at: string
          read_at: string | null
          user_id: string
        }
        Insert: {
          data?: Json
          email_attempts?: number
          email_due_at?: string | null
          emailed_at?: string | null
          group_key?: string | null
          id?: string
          kind: Database["public"]["Enums"]["notification_kind"]
          occurred_at?: string
          read_at?: string | null
          user_id: string
        }
        Update: {
          data?: Json
          email_attempts?: number
          email_due_at?: string | null
          emailed_at?: string | null
          group_key?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["notification_kind"]
          occurred_at?: string
          read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_batches: {
        Row: {
          business_id: string
          card_total_kobo: number
          created_at: string
          id: string
          paystack_fee_kobo: number | null
          reference: string
          status: string
          updated_at: string
        }
        Insert: {
          business_id: string
          card_total_kobo: number
          created_at?: string
          id?: string
          paystack_fee_kobo?: number | null
          reference: string
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          card_total_kobo?: number
          created_at?: string
          id?: string
          paystack_fee_kobo?: number | null
          reference?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_batches_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_events: {
        Row: {
          event_key: string
          payload: Json
          received_at: string
        }
        Insert: {
          event_key: string
          payload: Json
          received_at?: string
        }
        Update: {
          event_key?: string
          payload?: Json
          received_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          batch_id: string | null
          business_fee_kobo: number
          card_amount_kobo: number
          created_at: string
          engagement_id: string
          fee_config_id: string
          fee_notice_seen_at: string
          id: string
          paystack_fee_kobo: number | null
          reference: string
          status: string
          total_kobo: number
          updated_at: string
          wallet_part_kobo: number
        }
        Insert: {
          batch_id?: string | null
          business_fee_kobo: number
          card_amount_kobo: number
          created_at?: string
          engagement_id: string
          fee_config_id: string
          fee_notice_seen_at: string
          id?: string
          paystack_fee_kobo?: number | null
          reference: string
          status?: string
          total_kobo: number
          updated_at?: string
          wallet_part_kobo: number
        }
        Update: {
          batch_id?: string | null
          business_fee_kobo?: number
          card_amount_kobo?: number
          created_at?: string
          engagement_id?: string
          fee_config_id?: string
          fee_notice_seen_at?: string
          id?: string
          paystack_fee_kobo?: number | null
          reference?: string
          status?: string
          total_kobo?: number
          updated_at?: string
          wallet_part_kobo?: number
        }
        Relationships: [
          {
            foreignKeyName: "payments_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "payment_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_fee_config_id_fkey"
            columns: ["fee_config_id"]
            isOneToOne: false
            referencedRelation: "fee_config"
            referencedColumns: ["id"]
          },
        ]
      }
      payouts: {
        Row: {
          account_name: string
          amount_kobo: number
          approved_at: string | null
          approved_by: string | null
          bank_name: string
          created_at: string
          decision_reason: string | null
          fee_config_id: string
          id: string
          last4: string
          paid_at: string | null
          recipient_code: string
          reference: string | null
          status: string
          transfer_fee_kobo: number
          updated_at: string
          user_id: string
        }
        Insert: {
          account_name: string
          amount_kobo: number
          approved_at?: string | null
          approved_by?: string | null
          bank_name: string
          created_at?: string
          decision_reason?: string | null
          fee_config_id: string
          id?: string
          last4: string
          paid_at?: string | null
          recipient_code: string
          reference?: string | null
          status?: string
          transfer_fee_kobo: number
          updated_at?: string
          user_id: string
        }
        Update: {
          account_name?: string
          amount_kobo?: number
          approved_at?: string | null
          approved_by?: string | null
          bank_name?: string
          created_at?: string
          decision_reason?: string | null
          fee_config_id?: string
          id?: string
          last4?: string
          paid_at?: string | null
          recipient_code?: string
          reference?: string | null
          status?: string
          transfer_fee_kobo?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payouts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payouts_fee_config_id_fkey"
            columns: ["fee_config_id"]
            isOneToOne: false
            referencedRelation: "fee_config"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payouts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_domains: {
        Row: {
          added_by: string | null
          created_at: string
          domain: string
          note: string | null
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          domain: string
          note?: string | null
        }
        Update: {
          added_by?: string | null
          created_at?: string
          domain?: string
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "platform_domains_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_samples: {
        Row: {
          caption: string | null
          created_at: string
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: string
          image_version: number | null
          platform: Database["public"]["Enums"]["social_platform"] | null
          position: number
          post_url: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          caption?: string | null
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          image_version?: number | null
          platform?: Database["public"]["Enums"]["social_platform"] | null
          position: number
          post_url?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          caption?: string | null
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          image_version?: number | null
          platform?: Database["public"]["Enums"]["social_platform"] | null
          position?: number
          post_url?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_samples_hidden_by_fkey"
            columns: ["hidden_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portfolio_samples_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      post_drafts: {
        Row: {
          caption: string | null
          change_reasons: string[] | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          engagement_id: string
          id: string
          links: string[]
          reminded_at: string | null
          review_by: string
          round: number
          status: string
        }
        Insert: {
          caption?: string | null
          change_reasons?: string[] | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          engagement_id: string
          id?: string
          links: string[]
          reminded_at?: string | null
          review_by: string
          round: number
          status?: string
        }
        Update: {
          caption?: string | null
          change_reasons?: string[] | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          engagement_id?: string
          id?: string
          links?: string[]
          reminded_at?: string | null
          review_by?: string
          round?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_drafts_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_drafts_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      post_metric_snapshots: {
        Row: {
          comments: number | null
          engagement_id: string
          found: boolean
          id: string
          likes: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          post_id: string
          read_at: string
          shares: number | null
          source: string
          url: string
          views: number | null
        }
        Insert: {
          comments?: number | null
          engagement_id: string
          found?: boolean
          id?: string
          likes?: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          post_id: string
          read_at?: string
          shares?: number | null
          source: string
          url: string
          views?: number | null
        }
        Update: {
          comments?: number | null
          engagement_id?: string
          found?: boolean
          id?: string
          likes?: number | null
          platform?: Database["public"]["Enums"]["social_platform"]
          post_id?: string
          read_at?: string
          shares?: number | null
          source?: string
          url?: string
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "post_metric_snapshots_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          reason: Database["public"]["Enums"]["report_reason"]
          reporter_user_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          reason: Database["public"]["Enums"]["report_reason"]
          reporter_user_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          reason?: Database["public"]["Enums"]["report_reason"]
          reporter_user_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_reports_reporter_user_id_fkey"
            columns: ["reporter_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "profile_reports_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      proof_files: {
        Row: {
          bytes: number
          checkpoint_evidence_id: string | null
          click_proof_id: string | null
          content_type: string
          created_at: string
          dispute_statement_id: string | null
          expiry_notified_at: string | null
          id: string
          owner_id: string
          path: string
          removed_at: string | null
          state: string
          submission_id: string | null
        }
        Insert: {
          bytes: number
          checkpoint_evidence_id?: string | null
          click_proof_id?: string | null
          content_type: string
          created_at?: string
          dispute_statement_id?: string | null
          expiry_notified_at?: string | null
          id?: string
          owner_id: string
          path: string
          removed_at?: string | null
          state?: string
          submission_id?: string | null
        }
        Update: {
          bytes?: number
          checkpoint_evidence_id?: string | null
          click_proof_id?: string | null
          content_type?: string
          created_at?: string
          dispute_statement_id?: string | null
          expiry_notified_at?: string | null
          id?: string
          owner_id?: string
          path?: string
          removed_at?: string | null
          state?: string
          submission_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proof_files_checkpoint_evidence_id_fkey"
            columns: ["checkpoint_evidence_id"]
            isOneToOne: false
            referencedRelation: "checkpoint_evidence"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proof_files_click_proof_id_fkey"
            columns: ["click_proof_id"]
            isOneToOne: false
            referencedRelation: "click_proofs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proof_files_dispute_statement_id_fkey"
            columns: ["dispute_statement_id"]
            isOneToOne: false
            referencedRelation: "dispute_statements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proof_files_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proof_files_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_card_lines: {
        Row: {
          active: boolean
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["deliverable_kind"]
          note: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          position: number
          price_kobo: number
          turnaround_days: number
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["deliverable_kind"]
          note?: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          position: number
          price_kobo: number
          turnaround_days?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["deliverable_kind"]
          note?: string | null
          platform?: Database["public"]["Enums"]["social_platform"]
          position?: number
          price_kobo?: number
          turnaround_days?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_card_lines_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "rate_card_lines_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      rate_card_requests: {
        Row: {
          brief: string
          business_id: string
          campaign_id: string | null
          created_at: string
          creator_id: string
          decided_at: string | null
          decline_reason: string | null
          drafts_required: boolean
          engagement_id: string | null
          expires_at: string
          id: string
          kind: Database["public"]["Enums"]["deliverable_kind"]
          line_id: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          quantity: number
          status: Database["public"]["Enums"]["rate_request_status"]
          turnaround_days: number
          unit_price_kobo: number
          updated_at: string
        }
        Insert: {
          brief: string
          business_id: string
          campaign_id?: string | null
          created_at?: string
          creator_id: string
          decided_at?: string | null
          decline_reason?: string | null
          drafts_required?: boolean
          engagement_id?: string | null
          expires_at: string
          id?: string
          kind: Database["public"]["Enums"]["deliverable_kind"]
          line_id?: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          quantity: number
          status?: Database["public"]["Enums"]["rate_request_status"]
          turnaround_days: number
          unit_price_kobo: number
          updated_at?: string
        }
        Update: {
          brief?: string
          business_id?: string
          campaign_id?: string | null
          created_at?: string
          creator_id?: string
          decided_at?: string | null
          decline_reason?: string | null
          drafts_required?: boolean
          engagement_id?: string | null
          expires_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["deliverable_kind"]
          line_id?: string | null
          platform?: Database["public"]["Enums"]["social_platform"]
          quantity?: number
          status?: Database["public"]["Enums"]["rate_request_status"]
          turnaround_days?: number
          unit_price_kobo?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_card_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_card_requests_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_card_requests_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_card_requests_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_card_requests_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "rate_card_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit_hits: {
        Row: {
          hit_at: string
          key: string
        }
        Insert: {
          hit_at?: string
          key: string
        }
        Update: {
          hit_at?: string
          key?: string
        }
        Relationships: []
      }
      rating_reports: {
        Row: {
          created_at: string
          id: string
          note: string | null
          rating_id: string
          reason: Database["public"]["Enums"]["rating_report_reason"]
          reporter_id: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          note?: string | null
          rating_id: string
          reason: Database["public"]["Enums"]["rating_report_reason"]
          reporter_id: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          note?: string | null
          rating_id?: string
          reason?: Database["public"]["Enums"]["rating_report_reason"]
          reporter_id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rating_reports_rating_id_fkey"
            columns: ["rating_id"]
            isOneToOne: false
            referencedRelation: "hire_ratings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rating_reports_rating_id_fkey"
            columns: ["rating_id"]
            isOneToOne: false
            referencedRelation: "rating_voices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rating_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rating_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      ratings_launch: {
        Row: {
          id: boolean
          launched_at: string
        }
        Insert: {
          id?: boolean
          launched_at?: string
        }
        Update: {
          id?: boolean
          launched_at?: string
        }
        Relationships: []
      }
      reconciliation_runs: {
        Row: {
          difference_kobo: number
          expected_cash_kobo: number
          id: string
          note: string | null
          paystack_balance_kobo: number
          ran_at: string
        }
        Insert: {
          difference_kobo: number
          expected_cash_kobo: number
          id?: string
          note?: string | null
          paystack_balance_kobo: number
          ran_at?: string
        }
        Update: {
          difference_kobo?: number
          expected_cash_kobo?: number
          id?: string
          note?: string | null
          paystack_balance_kobo?: number
          ran_at?: string
        }
        Relationships: []
      }
      rehire_offers: {
        Row: {
          brief: string
          business_id: string
          campaign_id: string | null
          campaign_type: string
          created_at: string
          creator_id: string
          decided_at: string | null
          decline_reason: string | null
          deliver_by: string
          deliverables: Json
          drafts_required: boolean
          engagement_id: string | null
          expires_at: string
          id: string
          note: string | null
          price_kobo: number
          source_engagement_id: string
          status: Database["public"]["Enums"]["rehire_offer_status"]
          terms: Json | null
          title: string
          updated_at: string
        }
        Insert: {
          brief: string
          business_id: string
          campaign_id?: string | null
          campaign_type: string
          created_at?: string
          creator_id: string
          decided_at?: string | null
          decline_reason?: string | null
          deliver_by: string
          deliverables?: Json
          drafts_required?: boolean
          engagement_id?: string | null
          expires_at: string
          id?: string
          note?: string | null
          price_kobo: number
          source_engagement_id: string
          status?: Database["public"]["Enums"]["rehire_offer_status"]
          terms?: Json | null
          title: string
          updated_at?: string
        }
        Update: {
          brief?: string
          business_id?: string
          campaign_id?: string | null
          campaign_type?: string
          created_at?: string
          creator_id?: string
          decided_at?: string | null
          decline_reason?: string | null
          deliver_by?: string
          deliverables?: Json
          drafts_required?: boolean
          engagement_id?: string | null
          expires_at?: string
          id?: string
          note?: string | null
          price_kobo?: number
          source_engagement_id?: string
          status?: Database["public"]["Enums"]["rehire_offer_status"]
          terms?: Json | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rehire_offers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehire_offers_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehire_offers_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehire_offers_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehire_offers_source_engagement_id_fkey"
            columns: ["source_engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      screenings: {
        Row: {
          created_at: string
          id: string
          match_count: number
          provider_reference: string | null
          review_outcome: string | null
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          subject: string
          trigger: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          match_count?: number
          provider_reference?: string | null
          review_outcome?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status: string
          subject: string
          trigger: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          match_count?: number
          provider_reference?: string | null
          review_outcome?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          subject?: string
          trigger?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "screenings_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screenings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      slug_redirects: {
        Row: {
          created_at: string
          old_slug: string
          user_id: string
        }
        Insert: {
          created_at?: string
          old_slug: string
          user_id: string
        }
        Update: {
          created_at?: string
          old_slug?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "slug_redirects_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      social_connections: {
        Row: {
          access_expires_at: string
          access_token_enc: string
          connected_at: string
          external_id: string
          handle: string
          last_error: string | null
          last_read_at: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          refresh_expires_at: string
          refresh_token_enc: string
          scopes: string[]
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          access_expires_at: string
          access_token_enc: string
          connected_at?: string
          external_id: string
          handle: string
          last_error?: string | null
          last_read_at?: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          refresh_expires_at: string
          refresh_token_enc: string
          scopes?: string[]
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_expires_at?: string
          access_token_enc?: string
          connected_at?: string
          external_id?: string
          handle?: string
          last_error?: string | null
          last_read_at?: string | null
          platform?: Database["public"]["Enums"]["social_platform"]
          refresh_expires_at?: string
          refresh_token_enc?: string
          scopes?: string[]
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "social_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      submissions: {
        Row: {
          captured_on: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          denial_reasons: string[] | null
          engagement_id: string
          id: string
          links: string[]
          metrics: Json | null
          note: string | null
          reminded_1d_at: string | null
          reminded_3d_at: string | null
          report: string | null
          review_deadline_at: string
          round: number
          status: string
        }
        Insert: {
          captured_on?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          denial_reasons?: string[] | null
          engagement_id: string
          id?: string
          links?: string[]
          metrics?: Json | null
          note?: string | null
          reminded_1d_at?: string | null
          reminded_3d_at?: string | null
          report?: string | null
          review_deadline_at: string
          round: number
          status?: string
        }
        Update: {
          captured_on?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          denial_reasons?: string[] | null
          engagement_id?: string
          id?: string
          links?: string[]
          metrics?: Json | null
          note?: string | null
          reminded_1d_at?: string | null
          reminded_3d_at?: string | null
          report?: string | null
          review_deadline_at?: string
          round?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "submissions_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "submissions_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      tracked_links: {
        Row: {
          billable_clicks: number
          business_id: string
          campaign_id: string
          code: string
          created_at: string
          creator_id: string
          engagement_id: string
          id: string
          total_hits: number
        }
        Insert: {
          billable_clicks?: number
          business_id: string
          campaign_id: string
          code: string
          created_at?: string
          creator_id: string
          engagement_id: string
          id?: string
          total_hits?: number
        }
        Update: {
          billable_clicks?: number
          business_id?: string
          campaign_id?: string
          code?: string
          created_at?: string
          creator_id?: string
          engagement_id?: string
          id?: string
          total_hits?: number
        }
        Relationships: [
          {
            foreignKeyName: "tracked_links_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracked_links_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracked_links_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracked_links_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: true
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
        ]
      }
      ugc_campaign_terms: {
        Row: {
          campaign_id: string
          content_format: string
          deliverables_per_creator: number
          donts: string[]
          dos: string[]
          equipment_note: string | null
          languages: string[]
          max_video_seconds: number | null
          objective: string
          post_on: string[]
          product: string
          rights_email: boolean
          rights_months: number | null
          rights_organic_social: boolean
          rights_paid_ads: boolean
          rights_portfolio: boolean
          rights_product_pages: boolean
          rights_repost_by_others: boolean
          rights_territory: string
          rights_website: boolean
          samples_required: boolean
          script: string | null
          script_mode: string
          talking_points: string[]
          usage_platforms: string[]
        }
        Insert: {
          campaign_id: string
          content_format: string
          deliverables_per_creator: number
          donts?: string[]
          dos?: string[]
          equipment_note?: string | null
          languages?: string[]
          max_video_seconds?: number | null
          objective: string
          post_on?: string[]
          product: string
          rights_email?: boolean
          rights_months?: number | null
          rights_organic_social?: boolean
          rights_paid_ads?: boolean
          rights_portfolio?: boolean
          rights_product_pages?: boolean
          rights_repost_by_others?: boolean
          rights_territory: string
          rights_website?: boolean
          samples_required?: boolean
          script?: string | null
          script_mode: string
          talking_points?: string[]
          usage_platforms?: string[]
        }
        Update: {
          campaign_id?: string
          content_format?: string
          deliverables_per_creator?: number
          donts?: string[]
          dos?: string[]
          equipment_note?: string | null
          languages?: string[]
          max_video_seconds?: number | null
          objective?: string
          post_on?: string[]
          product?: string
          rights_email?: boolean
          rights_months?: number | null
          rights_organic_social?: boolean
          rights_paid_ads?: boolean
          rights_portfolio?: boolean
          rights_product_pages?: boolean
          rights_repost_by_others?: boolean
          rights_territory?: string
          rights_website?: boolean
          samples_required?: boolean
          script?: string | null
          script_mode?: string
          talking_points?: string[]
          usage_platforms?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "ugc_campaign_terms_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: true
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_agreements: {
        Row: {
          accepted_at: string
          application_id: string
          campaign_id: string
          creator_id: string
          terms: Json
        }
        Insert: {
          accepted_at?: string
          application_id: string
          campaign_id: string
          creator_id: string
          terms: Json
        }
        Update: {
          accepted_at?: string
          application_id?: string
          campaign_id?: string
          creator_id?: string
          terms?: Json
        }
        Relationships: [
          {
            foreignKeyName: "usage_agreements_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usage_agreements_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usage_agreements_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          auth_user_id: string
          created_at: string
          email: string
          id: string
          messaging_restricted_until: string | null
          role: Database["public"]["Enums"]["user_role"]
          suspended_at: string | null
        }
        Insert: {
          auth_user_id: string
          created_at?: string
          email: string
          id?: string
          messaging_restricted_until?: string | null
          role: Database["public"]["Enums"]["user_role"]
          suspended_at?: string | null
        }
        Update: {
          auth_user_id?: string
          created_at?: string
          email?: string
          id?: string
          messaging_restricted_until?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          suspended_at?: string | null
        }
        Relationships: []
      }
      verification_requests: {
        Row: {
          code: string
          created_at: string
          expires_at: string
          follower_count_seen: number | null
          handle: string
          id: string
          platform: Database["public"]["Enums"]["social_platform"]
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["verification_status"]
          submitted_at: string | null
          user_id: string
        }
        Insert: {
          code: string
          created_at?: string
          expires_at: string
          follower_count_seen?: number | null
          handle: string
          id?: string
          platform: Database["public"]["Enums"]["social_platform"]
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          submitted_at?: string | null
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          expires_at?: string
          follower_count_seen?: number | null
          handle?: string
          id?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          submitted_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "verification_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      waitlist: {
        Row: {
          created_at: string
          email: string
          id: string
          role: string
          source: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          role: string
          source?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          role?: string
          source?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      creator_audience: {
        Row: {
          check_id: string | null
          checked_at: string | null
          follower_count: number | null
          handle: string | null
          median_views: number | null
          platform: Database["public"]["Enums"]["social_platform"] | null
          post_count: number | null
          state: string | null
          user_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influencer_platforms_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "influencer_platforms_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      creator_platform_status: {
        Row: {
          audience_checked_at: string | null
          audience_follower_count: number | null
          audience_post_count: number | null
          audience_state: string | null
          effective_range: Database["public"]["Enums"]["follower_range"] | null
          followers_updated_at: string | null
          handle: string | null
          median_views: number | null
          platform: Database["public"]["Enums"]["social_platform"] | null
          self_reported_range:
            | Database["public"]["Enums"]["follower_range"]
            | null
          user_id: string | null
          verified: boolean | null
          verified_at: string | null
          verified_follower_count: number | null
        }
        Relationships: [
          {
            foreignKeyName: "influencer_platforms_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "influencer_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "influencer_platforms_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "listed_creators"
            referencedColumns: ["user_id"]
          },
        ]
      }
      listed_creators: {
        Row: {
          allow_indexing: boolean | null
          bio: string | null
          city: string | null
          cover_version: number | null
          created_at: string | null
          display_name: string | null
          hidden_at: string | null
          hidden_reason: string | null
          media_key: string | null
          niches: string[] | null
          photo_version: number | null
          published: boolean | null
          slug: string | null
          starting_rate_kobo: number | null
          state: string | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          allow_indexing?: boolean | null
          bio?: string | null
          city?: string | null
          cover_version?: number | null
          created_at?: string | null
          display_name?: string | null
          hidden_at?: string | null
          hidden_reason?: string | null
          media_key?: string | null
          niches?: string[] | null
          photo_version?: number | null
          published?: boolean | null
          slug?: string | null
          starting_rate_kobo?: number | null
          state?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          allow_indexing?: boolean | null
          bio?: string | null
          city?: string | null
          cover_version?: number | null
          created_at?: string | null
          display_name?: string | null
          hidden_at?: string | null
          hidden_reason?: string | null
          media_key?: string | null
          niches?: string[] | null
          photo_version?: number | null
          published?: boolean | null
          slug?: string | null
          starting_rate_kobo?: number | null
          state?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "influencer_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      rating_voices: {
        Row: {
          comment: string | null
          created_at: string | null
          engagement_id: string | null
          id: string | null
          rated_id: string | null
          rater_id: string | null
          rater_role: Database["public"]["Enums"]["user_role"] | null
          reply: string | null
          stars: number | null
        }
        Relationships: [
          {
            foreignKeyName: "hire_ratings_engagement_id_fkey"
            columns: ["engagement_id"]
            isOneToOne: false
            referencedRelation: "engagements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_ratings_rated_id_fkey"
            columns: ["rated_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_ratings_rater_id_fkey"
            columns: ["rater_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      abandon_stale_hypes: { Args: never; Returns: number }
      abandon_stale_identity_checks: { Args: never; Returns: number }
      accept_rate_request: { Args: { request: string }; Returns: string }
      accept_rehire_offer: {
        Args: { accept_usage_terms?: boolean; offer: string }
        Returns: string
      }
      accept_submission: { Args: { engagement: string }; Returns: string }
      active_strike_count: { Args: { person: string }; Returns: number }
      add_business_domain: { Args: { new_domain: string }; Returns: string }
      add_dispute_statement: {
        Args: {
          body: string
          dispute: string
          file_ids: string[]
          links: string[]
        }
        Returns: string
      }
      add_platform_domain: {
        Args: { new_domain: string; why: string }
        Returns: undefined
      }
      admin_business_wallets: { Args: never; Returns: Json }
      admin_creator_debts: {
        Args: never
        Returns: {
          blocked_at: string
          blocked_reason: string
          creator_id: string
          debt_kobo: number
          display_name: string
          early_release_blocked: boolean
          handle: string
        }[]
      }
      admin_engagement_trail: { Args: { engagement: string }; Returns: Json }
      admin_feedback_requests: {
        Args: never
        Returns: {
          admin_note: string
          created_at: string
          details: string
          duplicate_count: number
          duplicate_of_number: number
          id: string
          kind: string
          number: number
          sender_email: string
          sender_name: string
          sender_role: string
          shipped_at: string
          status: string
          title: string
        }[]
      }
      admin_hype_totals: {
        Args: { from_at: string; to_at: string }
        Returns: Json
      }
      admin_hype_trail: { Args: { hype: string }; Returns: Json }
      admin_ledger: {
        Args: {
          engagement: string
          event_type: string
          from_date: string
          person: string
          row_limit: number
          row_offset: number
          to_date: string
        }
        Returns: Json
      }
      admin_ledger_corrections: {
        Args: { page_limit: number; page_offset: number }
        Returns: Json
      }
      admin_list_hypes: {
        Args: {
          creator: string
          from_at: string
          page: number
          reference: string
          status: Database["public"]["Enums"]["hype_status"]
          to_at: string
        }
        Returns: Json
      }
      admin_platform_overview: { Args: never; Returns: Json }
      admin_waiting_summary: {
        Args: never
        Returns: {
          oldest: string
          queue: string
          waiting: number
        }[]
      }
      admin_set_early_release_block: {
        Args: { blocked: boolean; creator: string; reason: string }
        Returns: undefined
      }
      all_distinct: { Args: { items: string[] }; Returns: boolean }
      allow_identity_retry: {
        Args: { person: string; reason: string }
        Returns: undefined
      }
      answer_appeal: {
        Args: { answer: string; appeal: string; decline: boolean }
        Returns: undefined
      }
      application_sample_links: { Args: { campaign: string }; Returns: Json }
      apply_draft_deadline: { Args: { engagement: string }; Returns: boolean }
      apply_to_campaign: {
        Args: { campaign: string; note: string; proposed_price_kobo: number }
        Returns: string
      }
      apply_to_ugc_campaign: {
        Args: {
          accept: boolean
          campaign: string
          note: string
          proposed_price_kobo: number
          sample_links: Json
        }
        Returns: string
      }
      approve_application: {
        Args: { application: string; expected_price_kobo: number }
        Returns: string
      }
      approve_application_at_rate: {
        Args: {
          application: string
          expected_cpc_kobo: number
          expected_price_kobo: number
        }
        Returns: string
      }
      approve_payout: { Args: { payout: string }; Returns: Json }
      approve_post_draft: { Args: { draft: string }; Returns: string }
      audience_recheck_live: {
        Args: {
          creator: string
          on_platform: Database["public"]["Enums"]["social_platform"]
          request_handle: string
          requested_at: string
        }
        Returns: boolean
      }
      audience_state: {
        Args: { cutoff_bps: number; follower_count: number; views: number[] }
        Returns: string
      }
      audit_name: { Args: { person: string }; Returns: string }
      auto_approve_post_draft_if_overdue: {
        Args: { draft: string }
        Returns: boolean
      }
      batch_payment_summary: {
        Args: { batch_reference: string }
        Returns: Json
      }
      block_user: { Args: { other: string }; Returns: undefined }
      business_cac_facts: { Args: { person: string }; Returns: Json }
      call_send_emails_route: { Args: never; Returns: undefined }
      campaign_application_counts: {
        Args: never
        Returns: {
          campaign_id: string
          total: number
          waiting: number
        }[]
      }
      campaign_applications: { Args: { campaign: string }; Returns: Json }
      campaign_attachments: { Args: { campaign: string }; Returns: Json }
      campaign_card: {
        Args: {
          k: Database["public"]["Tables"]["campaigns"]["Row"]
          viewer: string
        }
        Returns: Json
      }
      campaign_click_results: { Args: { campaign: string }; Returns: Json }
      campaign_click_summary: { Args: { campaign: string }; Returns: Json }
      campaign_destination_state: {
        Args: { campaign: string }
        Returns: string
      }
      campaign_is_finished: { Args: { campaign: string }; Returns: boolean }
      campaign_no_longer_open: { Args: { campaign: string }; Returns: boolean }
      campaign_problems: {
        Args: { campaign: string; creator: string }
        Returns: Json
      }
      campaign_ugc_summary: { Args: { campaign: string }; Returns: Json }
      cancel_engagement: { Args: { engagement: string }; Returns: undefined }
      cancel_funded_engagement: {
        Args: { engagement: string; fee_notice_seen: boolean }
        Returns: undefined
      }
      change_handle_once: { Args: { new_handle: string }; Returns: string }
      check_standing: { Args: { person: string }; Returns: undefined }
      checkpoint_applicability: {
        Args: { due_on: string; started: string }
        Returns: string
      }
      claim_due_emails: {
        Args: { max: number }
        Returns: {
          attempts: number
          data: Json
          email: string
          email_applications: boolean
          email_campaigns: boolean
          email_hypes: boolean
          email_messages: boolean
          id: string
          kind: string
          name: string
          occurred_at: string
          read_at: string
          role: string
        }[]
      }
      claim_hype_receipt: { Args: { hype_reference: string }; Returns: Json }
      clean_note: { Args: { note: string }; Returns: string }
      clean_reason: { Args: { reason: string }; Returns: string }
      clear_cover: {
        Args: { creator: string; reason: string }
        Returns: number
      }
      clear_due_hypes: { Args: { person?: string }; Returns: number }
      clear_hub_background: {
        Args: { creator: string; reason: string }
        Returns: number
      }
      clear_hype_dispute: {
        Args: { event_key: string; reference: string }
        Returns: string
      }
      click_settles_at: { Args: { deliver_by: string }; Returns: string }
      click_window_end: { Args: { deliver_by: string }; Returns: string }
      click_window_open: {
        Args: { at: string; deliver_by: string }
        Returns: boolean
      }
      complete_finished_campaigns: { Args: never; Returns: number }
      consume_rate_limit: {
        Args: { p_key: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      contact_detail_kind: { Args: { body: string }; Returns: string }
      count_qualifying_creators: { Args: { campaign: string }; Returns: number }
      create_app_user: {
        Args: { requested_role: Database["public"]["Enums"]["user_role"] }
        Returns: string
      }
      create_hire_checkpoints: {
        Args: { campaign: string; engagement: string; started: string }
        Returns: undefined
      }
      creator_completed_jobs: { Args: { creator: string }; Returns: number }
      creator_media_keys: {
        Args: { creators: string[] }
        Returns: {
          media_key: string
          user_id: string
        }[]
      }
      creator_platforms_json: {
        Args: { creator: string; with_handles: boolean }
        Returns: Json
      }
      creator_portfolio: {
        Args: { creator_slug: string }
        Returns: {
          caption: string
          id: string
          image_version: number
          platform: Database["public"]["Enums"]["social_platform"]
          position: number
          post_url: string
        }[]
      }
      creator_rating_summaries: {
        Args: { creators: string[] }
        Returns: {
          average: number
          raters: number
          user_id: string
        }[]
      }
      creator_wallet_summary: {
        Args: { person: string }
        Returns: {
          debt_kobo: number
          earned_kobo: number
          fee_kobo: number
          held_kobo: number
          hypes_kobo: number
          next_clear_at: string
          other_kobo: number
          payouts_kobo: number
        }[]
      }
      current_fee_config: {
        Args: never
        Returns: {
          business_fee_bps: number
          created_at: string
          creator_fee_bps: number
          hype_early_release_bps: number
          hype_fee_bps: number
          hype_hold_days: number
          hype_max_kobo: number
          hype_min_kobo: number
          id: string
          min_fee_kobo: number
          min_payout_kobo: number
          paystack_rate: Json
          transfer_fee_tiers: Json
          transfer_stamp_duty_from_kobo: number
          transfer_stamp_duty_kobo: number
        }
        SetofOptions: {
          from: "*"
          to: "fee_config"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      current_user_id: { Args: never; Returns: string }
      current_user_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      decide_application: {
        Args: { application: string; decision: string; note: string }
        Returns: undefined
      }
      decide_dispute: {
        Args: {
          dispute: string
          outcome: string
          reason: string
          release_kobo: number
        }
        Returns: undefined
      }
      decline_rate_request: {
        Args: { reason?: string; request: string }
        Returns: undefined
      }
      decline_rehire_offer: {
        Args: { offer: string; reason?: string }
        Returns: undefined
      }
      delete_hire_rating: { Args: { engagement: string }; Returns: undefined }
      delete_draft_campaign: { Args: { campaign: string }; Returns: string[] }
      delete_orphan_campaign_files: { Args: never; Returns: string[] }
      delete_orphan_proof_files: { Args: never; Returns: string[] }
      delete_social_connection: {
        Args: {
          creator: string
          on_platform: Database["public"]["Enums"]["social_platform"]
        }
        Returns: undefined
      }
      deliverable_kind_allowed: {
        Args: {
          kind: Database["public"]["Enums"]["deliverable_kind"]
          on_platform: Database["public"]["Enums"]["social_platform"]
        }
        Returns: boolean
      }
      deny_submission: {
        Args: { engagement: string; reasons: string[] }
        Returns: string
      }
      destination_host: { Args: { url: string }; Returns: string }
      destination_on_platform: { Args: { url: string }; Returns: boolean }
      destination_state: {
        Args: { owner: string; url: string }
        Returns: string
      }
      destination_verified: {
        Args: { owner: string; url: string }
        Returns: boolean
      }
      director_verified: { Args: { person: string }; Returns: boolean }
      discard_campaign_upload: {
        Args: { file_id: string; owner: string }
        Returns: string
      }
      dismiss_rating_report: {
        Args: { note?: string; report: string }
        Returns: undefined
      }
      display_name_of: { Args: { person: string }; Returns: string }
      drafts_waiting_for_me: { Args: never; Returns: Json }
      early_release_preview: { Args: never; Returns: Json }
      edit_application: {
        Args: { application: string; note: string; proposed_price_kobo: number }
        Returns: undefined
      }
      engagement_click_summary: { Args: { engagement: string }; Returns: Json }
      engagement_details: { Args: { engagement: string }; Returns: Json }
      engagement_json: {
        Args: { e: Database["public"]["Tables"]["engagements"]["Row"] }
        Returns: Json
      }
      engagement_lapsed: {
        Args: { e: Database["public"]["Tables"]["engagements"]["Row"] }
        Returns: boolean
      }
      expire_unpaid_engagements: {
        Args: { campaign?: string }
        Returns: number
      }
      fee_kobo: {
        Args: { amount: number; bps: number; min_fee: number }
        Returns: number
      }
      campaign_business_logo_path: {
        Args: { campaign: string }
        Returns: string
      }
      business_logo_paths: {
        Args: { owners: string[] }
        Returns: { owner_id: string; path: string }[]
      }
      remove_click_price: { Args: { niche: string }; Returns: undefined }
      set_business_logo: {
        Args: { owner: string; path: string }
        Returns: string
      }
      media_due_for_deletion: {
        Args: { retention_days: number }
        Returns: {
          area: string
          campaign_id: string
          due_on: string
          file_id: string
          hire_id: string
          other_party_id: string
          owner_id: string
          path: string
        }[]
      }
      media_due_for_warning: {
        Args: { retention_days: number; warning_days: number }
        Returns: {
          area: string
          campaign_id: string
          due_on: string
          file_id: string
          hire_id: string
          other_party_id: string
          owner_id: string
          path: string
        }[]
      }
      mark_media_removed: {
        Args: { file_ids: string[]; retention_days: number }
        Returns: number
      }
      mark_media_warned: {
        Args: { file_ids: string[]; retention_days: number; warning_days: number }
        Returns: number
      }
      register_proof_video: {
        Args: { bytes: number; owner: string; path: string }
        Returns: string
      }
      finish_proof_video: {
        Args: {
          bytes: number
          content_type: string
          file_id: string
          owner: string
          path: string
        }
        Returns: undefined
      }
      discard_proof_upload: {
        Args: { file_id: string; owner: string }
        Returns: string
      }
      remove_proof_video_as_admin: {
        Args: { file: string; reason: string }
        Returns: string
      }
      finish_campaign_video: {
        Args: { bytes: number; file_id: string; owner: string; path: string }
        Returns: undefined
      }
      finish_campaign_pdf: {
        Args: {
          bytes: number
          file_id: string
          owner: string
          pages: number
          path: string
        }
        Returns: undefined
      }
      finish_email: {
        Args: { notification: string; was_sent: boolean }
        Returns: undefined
      }
      finish_identity_check: {
        Args: { check_reference: string; decision: Json; event_key: string }
        Returns: string
      }
      finish_payout: {
        Args: {
          event_key: string
          outcome: string
          payload: Json
          reference: string
        }
        Returns: string
      }
      fixed_price_clicks: { Args: { campaign: string }; Returns: Json }
      fixed_price_own_link: { Args: { engagement: string }; Returns: Json }
      follower_range_for: {
        Args: { follower_count: number }
        Returns: Database["public"]["Enums"]["follower_range"]
      }
      fund_engagement: { Args: { payment: string }; Returns: boolean }
      generate_campaign_checkpoints: {
        Args: { campaign: string }
        Returns: undefined
      }
      get_campaign: { Args: { campaign: string }; Returns: Json }
      get_listed_creator: {
        Args: { creator_slug: string }
        Returns: {
          allow_indexing: boolean
          bio: string
          city: string
          completed_jobs: number
          cover_version: number
          details_visible: boolean
          display_name: string
          is_self: boolean
          media_key: string
          member_since: string
          niches: string[]
          photo_version: number
          platforms: Json
          slug: string
          starting_rate_kobo: number
          state: string
          updated_at: string
          user_id: string
        }[]
      }
      get_own_ugc_campaign: { Args: { campaign: string }; Returns: Json }
      handle_availability: { Args: { h: string }; Returns: string }
      handle_in_use: { Args: { h: string }; Returns: boolean }
      handle_is_reserved: { Args: { h: string }; Returns: boolean }
      held_places: { Args: { campaign: string }; Returns: number }
      hide_portfolio_sample: {
        Args: { reason: string; sample: string }
        Returns: undefined
      }
      hide_rating: {
        Args: { rating: string; reason: string }
        Returns: undefined
      }
      hire_ended_unpaid: { Args: { application: string }; Returns: boolean }
      hire_post_drafts: { Args: { engagement: string }; Returns: Json }
      hire_post_figures: {
        Args: { hires: string[] }
        Returns: {
          comments: number | null
          engagement_id: string
          found: boolean
          id: string
          likes: number | null
          platform: Database["public"]["Enums"]["social_platform"]
          post_id: string
          read_at: string
          shares: number | null
          source: string
          url: string
          views: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "post_metric_snapshots"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      hire_post_links: { Args: { hire: string }; Returns: string[] }
      hire_rateable: {
        Args: { engagement: string; person: string }
        Returns: string
      }
      hire_rating_closes_at: { Args: { engagement: string }; Returns: string }
      hire_rating_revealed: { Args: { engagement: string }; Returns: boolean }
      hire_rating_state: { Args: { engagement: string }; Returns: Json }
      hire_usage_agreement: { Args: { engagement: string }; Returns: Json }
      home_creators: {
        Args: never
        Returns: {
          city: string
          display_name: string
          media_key: string
          niches: string[]
          photo_version: number
          picked: boolean
          platforms: Json
          slug: string
          state: string
        }[]
      }
      hub_link_thumbnail_state: {
        Args: { creator: string }
        Returns: {
          checked_at: string
          link_id: string
          media_key: string
          thumbnail_url: string
          url: string
          version: number
        }[]
      }
      hub_page: { Args: { h: string }; Returns: Json }
      hub_sections_valid: { Args: { sections: string[] }; Returns: boolean }
      hub_stats: { Args: never; Returns: Json }
      hub_supporters: {
        Args: { h: string }
        Returns: {
          message: string
          paid_at: string
          supporter_name: string
        }[]
      }
      hub_visible: {
        Args: { p: Database["public"]["Tables"]["influencer_profiles"]["Row"] }
        Returns: boolean
      }
      hype_amounts: {
        Args: {
          amount: number
          cfg: Database["public"]["Tables"]["fee_config"]["Row"]
        }
        Returns: Record<string, unknown>
      }
      hype_charge: {
        Args: {
          amount: number
          cfg: Database["public"]["Tables"]["fee_config"]["Row"]
        }
        Returns: number
      }
      hype_creator: { Args: { hype_reference: string }; Returns: Json }
      identity_attempt_state: {
        Args: { check_kind: string; person: string }
        Returns: Json
      }
      identity_capped_people: {
        Args: never
        Returns: {
          answered: number
          kind: string
          last_answered_at: string
          next_allowed_at: string
          user_id: string
        }[]
      }
      identity_check_by_reference: {
        Args: { check_reference: string }
        Returns: Json
      }
      identity_checks_required: { Args: never; Returns: boolean }
      identity_checks_to_poll: { Args: { max: number }; Returns: string[] }
      identity_fingerprint_matches: {
        Args: { check_kind: string; fingerprint: string; person: string }
        Returns: boolean
      }
      identity_verified: { Args: { person: string }; Returns: boolean }
      indexable_creators: {
        Args: never
        Returns: {
          slug: string
          updated_at: string
        }[]
      }
      is_blocked_between: { Args: { a: string; b: string }; Returns: boolean }
      is_participant: {
        Args: { conversation: string; person: string }
        Returns: boolean
      }
      is_suspended: { Args: { person: string }; Returns: boolean }
      lagos_today: { Args: never; Returns: string }
      lapse_due_rate_requests: { Args: { who?: string }; Returns: number }
      lapse_due_rehire_offers: { Args: { who?: string }; Returns: number }
      lapse_rate_requests: { Args: never; Returns: number }
      lapse_rehire_offers: { Args: never; Returns: number }
      ledger_event_rank: { Args: { event_type: string }; Returns: number }
      ledger_totals: { Args: never; Returns: Json }
      lift_suspension: {
        Args: { person: string; reason: string }
        Returns: undefined
      }
      link_summary: {
        Args: {
          k: Database["public"]["Tables"]["campaigns"]["Row"]
          link: Database["public"]["Tables"]["tracked_links"]["Row"]
        }
        Returns: Json
      }
      list_audience_rechecks: {
        Args: never
        Returns: {
          checked_at: string
          display_name: string
          follower_count: number
          handle: string
          median_views: number
          platform: Database["public"]["Enums"]["social_platform"]
          post_count: number
          request_id: string
          requested_at: string
          slug: string
          user_id: string
        }[]
      }
      list_business_ratings: {
        Args: { business: string }
        Returns: {
          comment: string
          rated_month: string
          rater_name: string
          rating_id: string
          reply: string
          stars: number
        }[]
      }
      list_creator_ratings: {
        Args: { creator: string }
        Returns: {
          comment: string
          rated_month: string
          rater_name: string
          rating_id: string
          reply: string
          stars: number
        }[]
      }
      list_hidden_ratings: {
        Args: { page_offset?: number; page_size?: number }
        Returns: {
          comment: string
          engagement_id: string
          hidden_at: string
          hidden_reason: string
          rated_name: string
          rater_name: string
          rating_id: string
          reply: string
          stars: number
        }[]
      }
      list_hub_handles: {
        Args: never
        Returns: {
          handle: string
          updated_at: string
        }[]
      }
      list_open_campaigns: {
        Args: {
          campaign_type_filter?: string
          content_style_filter?: string
          niche_slug?: string
          on_platform?: Database["public"]["Enums"]["social_platform"]
          page_offset?: number
          page_size?: number
          qualified_only?: boolean
          search?: string
        }
        Returns: {
          campaign: Json
          total_count: number
        }[]
      }
      list_rating_reports: {
        Args: never
        Returns: {
          comment: string
          engagement_id: string
          note: string
          rated_id: string
          rated_name: string
          rated_role: Database["public"]["Enums"]["user_role"]
          rated_slug: string
          rater_id: string
          rater_name: string
          rater_slug: string
          rating_id: string
          reason: Database["public"]["Enums"]["rating_report_reason"]
          reply: string
          report_id: string
          reported_at: string
          reporter_id: string
          stars: number
        }[]
      }
      list_verified_platforms: {
        Args: { page_offset?: number; page_size?: number }
        Returns: {
          audience_follower_count: number
          checked_at: string
          display_name: string
          handle: string
          median_views: number
          platform: Database["public"]["Enums"]["social_platform"]
          slug: string
          state: string
          total_count: number
          user_id: string
          verified_follower_count: number
        }[]
      }
      mark_business_domain_checked: {
        Args: { dom: string; found: boolean; owner: string }
        Returns: undefined
      }
      mark_conversation_read: {
        Args: { conversation: string }
        Returns: undefined
      }
      mark_feedback_duplicate: {
        Args: { main_number: number; request_id: string }
        Returns: undefined
      }
      mark_hype_disputed: {
        Args: { event_key: string; reference: string }
        Returns: string
      }
      mark_notifications_read: { Args: { ids?: string[] }; Returns: number }
      mark_social_needs_reconnect: {
        Args: {
          creator: string
          on_platform: Database["public"]["Enums"]["social_platform"]
          reason: string
          seen_access_expires: string
        }
        Returns: undefined
      }
      median_views: { Args: { views: number[] }; Returns: number }
      move_rate_line: {
        Args: { dir: string; line: string }
        Returns: undefined
      }
      my_applications: { Args: never; Returns: Json }
      my_blocks: { Args: never; Returns: Json }
      my_conversations: { Args: never; Returns: Json }
      my_feedback_requests: {
        Args: never
        Returns: {
          admin_note: string
          created_at: string
          details: string
          id: string
          kind: string
          merged: boolean
          number: number
          status: string
          title: string
        }[]
      }
      my_hype_totals: {
        Args: never
        Returns: {
          amount_kobo: number
          hypes: number
          net_kobo: number
        }[]
      }
      my_hypes: {
        Args: never
        Returns: {
          amount_kobo: number
          anonymous: boolean
          charge_kobo: number
          clears_at: string
          created_at: string
          disputed_at: string
          fee_kobo: number
          hidden_from_supporters: boolean
          id: string
          message: string
          net_kobo: number
          paid_at: string
          reference: string
          reversed_at: string
          status: Database["public"]["Enums"]["hype_status"]
          supporter_name: string
          total_kobo: number
        }[]
      }
      my_identity_checks: {
        Args: never
        Returns: {
          company_name_on_record: string
          created_at: string
          decided_at: string
          failure_reason: string
          id_last3: string
          kind: string
          legal_name_on_record: string
          registration_number: string
          status: string
        }[]
      }
      my_rate_requests: { Args: never; Returns: Json }
      my_rehire_offers: { Args: never; Returns: Json }
      new_link_code: { Args: never; Returns: string }
      new_verification_code: { Args: never; Returns: string }
      non_delivery_dispute_at: {
        Args: { e: Database["public"]["Tables"]["engagements"]["Row"] }
        Returns: string
      }
      notify: {
        Args: {
          facts: Json
          key?: string
          person: string
          what: Database["public"]["Enums"]["notification_kind"]
        }
        Returns: undefined
      }
      open_campaign_count: { Args: never; Returns: number }
      open_dispute: {
        Args: {
          engagement: string
          file_ids: string[]
          links: string[]
          reason: string
        }
        Returns: string
      }
      open_ugc_campaign_count: { Args: never; Returns: number }
      own_audience: {
        Args: never
        Returns: {
          checked_at: string
          follower_count: number
          handle: string
          median_views: number
          platform: Database["public"]["Enums"]["social_platform"]
          post_count: number
          recheck_available_at: string
          recheck_open: boolean
          state: string
          verified_at: string
          verified_follower_count: number
        }[]
      }
      own_rating_summary: {
        Args: never
        Returns: {
          average: number
          raters: number
        }[]
      }
      own_received_ratings: {
        Args: never
        Returns: {
          comment: string
          engagement_id: string
          hidden: boolean
          rated_month: string
          rater_name: string
          rating_id: string
          replied_at: string
          reply: string
          reply_editable: boolean
          stars: number
        }[]
      }
      own_social_connections: {
        Args: never
        Returns: {
          connected_at: string
          handle: string
          last_error: string
          last_read_at: string
          platform: Database["public"]["Enums"]["social_platform"]
          scopes: string[]
          status: string
        }[]
      }
      pay_creator_debt: { Args: never; Returns: Json }
      pay_from_wallet: {
        Args: { engagement: string; fee_notice_seen: boolean }
        Returns: undefined
      }
      pay_out_business_wallet: {
        Args: {
          amount_kobo: number
          business: string
          reason: string
          reference: string
        }
        Returns: string
      }
      payment_in_flight: { Args: { engagement: string }; Returns: boolean }
      paystack_charge: {
        Args: { charged: number; rate: Json }
        Returns: number
      }
      post_ledger_group: {
        Args: {
          actor: string
          config: string
          engagement: string
          event_type: string
          hype?: string
          lines: Json
          payment: string
          payout: string
          reason: string
          reference: string
        }
        Returns: string
      }
      post_url_fits_platform: {
        Args: {
          on_platform: Database["public"]["Enums"]["social_platform"]
          url: string
        }
        Returns: boolean
      }
      prune_notifications: { Args: never; Returns: number }
      public_rate_card: { Args: { h: string }; Returns: Json }
      raise_admin_alert: {
        Args: { detail: string; kind: string; reference: string }
        Returns: boolean
      }
      rate_hire: {
        Args: { comment?: string; engagement: string; stars: number }
        Returns: string
      }
      rate_line_text: {
        Args: {
          of_kind: Database["public"]["Enums"]["deliverable_kind"]
          on_platform: Database["public"]["Enums"]["social_platform"]
          qty: number
        }
        Returns: string
      }
      rating_summary: { Args: { rated: string }; Returns: Json }
      recent_cac_cache: {
        Args: { person: string; rc_number: string }
        Returns: Json
      }
      reconciliation_figures: {
        Args: { paystack_balance_kobo: number; totals: Json }
        Returns: Json
      }
      record_audience_check: {
        Args: {
          creator: string
          follower_count: number
          on_platform: Database["public"]["Enums"]["social_platform"]
          recent_views: number[]
        }
        Returns: string
      }
      record_batch_payment: {
        Args: {
          event_key: string
          paid_kobo: number
          payload: Json
          paystack_fee_kobo: number
          reference: string
        }
        Returns: Json
      }
      record_card_payment: {
        Args: {
          event_key: string
          paid_kobo: number
          payload: Json
          paystack_fee_kobo: number
          reference: string
        }
        Returns: string
      }
      record_click: {
        Args: {
          client_class: string
          code: string
          network_hash?: string
          referrer_host: string
          source: string
          ua_hash: string
          visitor_hash: string
        }
        Returns: Json
      }
      record_click_proof: {
        Args: {
          engagement: string
          file_ids: string[]
          links: string[]
          note: string
        }
        Returns: string
      }
      record_connected_audience_check: {
        Args: {
          account_handle: string
          creator: string
          follower_count: number
          on_platform: Database["public"]["Enums"]["social_platform"]
          recent_views: number[]
        }
        Returns: string
      }
      record_hub_link_click: {
        Args: { link: string; visitor: string }
        Returns: string
      }
      record_hub_view: {
        Args: { h: string; visitor: string }
        Returns: undefined
      }
      record_hype_payment: {
        Args: {
          currency: string
          event_key: string
          paid_at: string
          paid_kobo: number
          payload: Json
          paystack_fee_kobo: number
          reference: string
        }
        Returns: string
      }
      record_link_scan: {
        Args: {
          answer: string
          by_provider: string
          found: string[]
          scanned_url: string
        }
        Returns: undefined
      }
      record_post_snapshots: {
        Args: { hire: string; rows: Json }
        Returns: undefined
      }
      record_reconciliation: {
        Args: { paystack_balance_kobo: number }
        Returns: Json
      }
      record_screening: {
        Args: {
          match_count: number
          person: string
          provider_reference: string
          status: string
          subject: string
          trigger: string
        }
        Returns: string
      }
      record_strike: {
        Args: { dedupe: string; detail: string; flag: string; person: string }
        Returns: Json
      }
      refresh_cac_directors: {
        Args: { new_directors: Json; person: string }
        Returns: undefined
      }
      register_campaign_file: {
        Args: {
          bytes: number
          file_id: string
          kind: string
          name: string
          owner: string
          pages: number
          path: string
          state: string
        }
        Returns: undefined
      }
      register_proof_file: {
        Args: {
          bytes: number
          content_type: string
          owner: string
          path: string
        }
        Returns: string
      }
      rehire_eligible_hire: {
        Args: { engagement: string; me: string }
        Returns: {
          agreed_price_kobo: number
          application_id: string
          approved_at: string
          business_fee_kobo: number | null
          business_id: string
          campaign_id: string
          cancel_fee_notice_seen_at: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          click_hold_notified_at: string | null
          clicks_stopped_at: string | null
          cpc_kobo: number | null
          creator_fee_bps: number | null
          creator_id: string
          creator_min_fee_kobo: number | null
          fee_config_id: string | null
          funded_at: string | null
          id: string
          pay_by: string
          refunded_kobo: number | null
          released_kobo: number | null
          settle_outcome: string | null
          settled_at: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["engagement_status"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "engagements"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rehire_prefill: { Args: { engagement: string }; Returns: Json }
      reject_payout: {
        Args: { payout: string; reason: string }
        Returns: undefined
      }
      relax_standing: { Args: { person: string }; Returns: undefined }
      release_held_hypes_early: {
        Args: { expected_held_kobo: number }
        Returns: Json
      }
      release_if_overdue: {
        Args: { e: Database["public"]["Tables"]["engagements"]["Row"] }
        Returns: boolean
      }
      release_overdue_submissions: {
        Args: never
        Returns: {
          failed: number
          released: number
        }[]
      }
      remind_post_draft_if_due: { Args: { draft: string }; Returns: boolean }
      remove_business_domain: { Args: { dom: string }; Returns: undefined }
      remove_campaign_attachment: {
        Args: { attachment: string; reason: string; what: string }
        Returns: string
      }
      remove_platform_domain: { Args: { dom: string }; Returns: undefined }
      reply_to_rating: {
        Args: { body: string; rating: string }
        Returns: undefined
      }
      report_campaign: {
        Args: {
          campaign: string
          note?: string
          reason_code: Database["public"]["Enums"]["campaign_report_reason"]
        }
        Returns: undefined
      }
      report_creator: {
        Args: {
          creator_slug: string
          note?: string
          reason_code: Database["public"]["Enums"]["report_reason"]
        }
        Returns: undefined
      }
      report_rating: {
        Args: {
          note?: string
          rating: string
          reason: Database["public"]["Enums"]["rating_report_reason"]
        }
        Returns: string
      }
      request_audience_recheck: {
        Args: { on_platform: Database["public"]["Enums"]["social_platform"] }
        Returns: string
      }
      request_draft_changes: {
        Args: { draft: string; reasons: string[] }
        Returns: string
      }
      request_handle_verification: {
        Args: {
          target_platform: Database["public"]["Enums"]["social_platform"]
        }
        Returns: {
          code: string
          expires_at: string
          id: string
        }[]
      }
      request_payout: { Args: { amount_kobo: number }; Returns: string }
      require_admin: { Args: never; Returns: string }
      reserve_handle: {
        Args: { for_email: string; h: string }
        Returns: string
      }
      resolve_admin_alert: {
        Args: { alert_id: string; note: string }
        Returns: undefined
      }
      resolve_campaign_report: {
        Args: { report_id: string }
        Returns: undefined
      }
      resolve_profile_report: {
        Args: { report_id: string }
        Returns: undefined
      }
      reverse_hype: {
        Args: {
          chargeback_fee_kobo: number
          event_key: string
          reference: string
          refunded_kobo: number
        }
        Returns: Json
      }
      reverse_paid_payout: {
        Args: {
          payout: string
          reason: string
          reference: string
          returned_kobo: number
        }
        Returns: string
      }
      review_handle_verification: {
        Args: {
          approve: boolean
          follower_count?: number
          recent_views?: number[]
          reject_reason?: string
          request_id: string
        }
        Returns: undefined
      }
      review_identity_check: {
        Args: { check_id: string; outcome: string; reason: string }
        Returns: undefined
      }
      review_screening: {
        Args: { outcome: string; reason: string; screening: string }
        Returns: undefined
      }
      run_checkpoint_notices: { Args: never; Returns: Json }
      run_checkpoint_notices_for: {
        Args: { engagement: string }
        Returns: Json
      }
      run_draft_deadlines: { Args: never; Returns: Json }
      run_rating_reveals: { Args: never; Returns: number }
      save_bank_account: {
        Args: {
          account_name: string
          bank_code: string
          bank_name: string
          last4: string
          recipient_code: string
        }
        Returns: undefined
      }
      save_bank_account_for: {
        Args: {
          account_name: string
          bank_code: string
          bank_name: string
          last4: string
          person: string
          recipient_code: string
        }
        Returns: undefined
      }
      save_campaign_draft: {
        Args: {
          applications_close_on: string
          blocked_channels?: string[]
          brief: string
          campaign_id: string
          checkpoint_evidence?: string[]
          checkpoint_interval_days?: number
          checkpoints_enabled?: boolean
          content_style?: string
          cpc_kobo?: number
          deliver_by: string
          deliverables: Json
          destination_url?: string
          ends_on?: string
          final_requirements?: string[]
          guidelines: string
          niches: string[]
          payment_model?: Database["public"]["Enums"]["payment_model"]
          places: number
          platforms: Json
          post_from: string
          price_kobo: number
          states: string[]
          title: string
          utm_tags?: boolean
          verified_only: boolean
          views_fit_only?: boolean
        }
        Returns: string
      }
      save_email_preferences: {
        Args: {
          applications: boolean
          campaigns: boolean
          hypes?: boolean
          messages: boolean
        }
        Returns: undefined
      }
      save_hub_links: { Args: { links: Json }; Returns: undefined }
      save_social_connection: {
        Args: {
          access_enc: string
          access_expires: string
          account_handle: string
          account_id: string
          creator: string
          granted_scopes: string[]
          on_platform: Database["public"]["Enums"]["social_platform"]
          refresh_enc: string
          refresh_expires: string
        }
        Returns: undefined
      }
      save_ugc_campaign_draft: {
        Args: { campaign_id: string; shared: Json; terms: Json }
        Returns: string
      }
      screening_facts: { Args: { person: string }; Returns: Json }
      screening_state: { Args: { person: string }; Returns: string }
      search_creators: {
        Args: {
          hide_low_views?: boolean
          in_state?: string
          max_rate_kobo?: number
          min_followers?: Database["public"]["Enums"]["follower_range"]
          niche_slug?: string
          on_platform?: Database["public"]["Enums"]["social_platform"]
          page_offset?: number
          page_size?: number
          search?: string
          sort?: string
        }
        Returns: {
          bio: string
          city: string
          cover_version: number
          display_name: string
          media_key: string
          niches: string[]
          photo_version: number
          platforms: Json
          slug: string
          starting_rate_kobo: number
          state: string
          total_count: number
        }[]
      }
      search_pattern: { Args: { words: string }; Returns: string }
      send_message: {
        Args: { body: string; conversation: string; dedupe: string }
        Returns: Json
      }
      send_rate_request: {
        Args: {
          brief: string
          line: string
          qty: number
          require_draft?: boolean
        }
        Returns: string
      }
      send_rehire_offer: {
        Args: {
          offer_brief: string
          offer_deliver_by: string
          offer_deliverables: Json
          offer_note: string
          offer_price_kobo: number
          offer_require_draft?: boolean
          offer_terms: Json
          offer_title: string
          source_engagement: string
        }
        Returns: string
      }
      send_review_reminders: { Args: never; Returns: number }
      set_application_rate: {
        Args: { application: string; rate_kobo: number }
        Returns: undefined
      }
      set_audience_cutoff: {
        Args: {
          min_views_bps: number
          on_platform: Database["public"]["Enums"]["social_platform"]
        }
        Returns: undefined
      }
      set_campaign_attachments: {
        Args: { campaign: string; files: string[]; links: Json }
        Returns: string[]
      }
      set_campaign_drafts_required: {
        Args: { campaign: string; required: boolean }
        Returns: undefined
      }
      set_click_price: {
        Args: {
          new_min_kobo: number
          new_suggested_kobo: number
          niche: string
        }
        Returns: undefined
      }
      set_creator_hidden: {
        Args: { creator: string; reason: string }
        Returns: undefined
      }
      set_feedback_status: {
        Args: { new_status: string; note: string; request_id: string }
        Returns: undefined
      }
      set_first_handle: { Args: { new_handle: string }; Returns: string }
      set_home_creator_picks: {
        Args: { creator_slugs: string[] }
        Returns: undefined
      }
      set_hub_link_thumbnail: {
        Args: { for_url: string; link: string; new_version: number }
        Returns: Json
      }
      set_hype_hidden: {
        Args: { hidden: boolean; hype: string }
        Returns: undefined
      }
      set_identity_checks_required: {
        Args: { required: boolean }
        Returns: boolean
      }
      settle_click_hire: {
        Args: { actor: string; engagement: string; reason: string }
        Returns: boolean
      }
      settle_due_click_hires: { Args: never; Returns: Json }
      settle_engagement: {
        Args: {
          engagement: string
          outcome: string
          reason: string
          release_kobo: number
        }
        Returns: undefined
      }
      settle_engagement_internal: {
        Args: {
          actor: string
          engagement: string
          outcome: string
          reason: string
          release_kobo: number
          release_status?: Database["public"]["Enums"]["engagement_status"]
        }
        Returns: undefined
      }
      settle_money: {
        Args: {
          actor: string
          cancel_reason: string
          engagement: string
          fault: boolean
          new_status: Database["public"]["Enums"]["engagement_status"]
          outcome: string
          reason: string
          released: number
        }
        Returns: undefined
      }
      ship_feedback: { Args: { main: string }; Returns: undefined }
      slug_redirect_target: { Args: { old: string }; Returns: string }
      standing_problem: { Args: { person: string }; Returns: string }
      standing_review: { Args: never; Returns: Json }
      start_batch_payment: {
        Args: { engagements: string[]; fee_notice_seen: boolean }
        Returns: Json
      }
      start_conversation: {
        Args: { application?: string; creator: string }
        Returns: string
      }
      start_engagement: { Args: { engagement: string }; Returns: undefined }
      start_hype: {
        Args: {
          amount: number
          anonymous: boolean
          creator: string
          email: string
          message: string
          supporter_name: string
        }
        Returns: Json
      }
      start_identity_check: {
        Args: { kind: string; legal_name: string }
        Returns: Json
      }
      start_payment: {
        Args: { engagement: string; fee_notice_seen: boolean }
        Returns: Json
      }
      submit_appeal: { Args: { message: string }; Returns: string }
      submit_checkpoint: {
        Args: {
          captured_on: string
          file_ids: string[]
          hire_checkpoint: string
          links: string[]
          metrics: Json
          note: string
          period_from: string
          period_to: string
        }
        Returns: string
      }
      submit_feedback: {
        Args: { details: string; kind: string; title: string }
        Returns: {
          id: string
          number: number
        }[]
      }
      submit_handle_verification: {
        Args: { request_id: string }
        Returns: undefined
      }
      submit_kickoff: {
        Args: {
          confirmed_brief: boolean
          confirmed_started: boolean
          engagement: string
          file_ids: string[]
          note: string
        }
        Returns: string
      }
      submit_post_draft: {
        Args: { caption: string; engagement: string; links: string[] }
        Returns: string
      }
      submit_work:
        | {
            Args: {
              captured_on: string
              engagement: string
              file_ids: string[]
              links: string[]
              metrics: Json
              note: string
              report: string
            }
            Returns: string
          }
        | {
            Args: {
              engagement: string
              file_ids: string[]
              links: string[]
              note: string
            }
            Returns: string
          }
      swap_portfolio_samples: {
        Args: { first_sample: string; second_sample: string }
        Returns: undefined
      }
      transfer_fee_for: { Args: { amount_kobo: number }; Returns: number }
      transition_campaign: {
        Args: { action: string; campaign_id: string; note?: string }
        Returns: Database["public"]["Enums"]["campaign_status"]
      }
      ugc_clean_points: { Args: { points: Json }; Returns: string[] }
      ugc_points_ok: {
        Args: { max_chars: number; max_items: number; points: string[] }
        Returns: boolean
      }
      ugc_text_list: { Args: { items: Json }; Returns: string[] }
      unblock_user: { Args: { other: string }; Returns: undefined }
      unhide_rating: {
        Args: { rating: string; reason: string }
        Returns: undefined
      }
      unmark_feedback_duplicate: {
        Args: { request_id: string }
        Returns: undefined
      }
      unread_in: {
        Args: { conversation: string; person: string }
        Returns: number
      }
      unread_message_count: { Args: never; Returns: number }
      update_social_tokens: {
        Args: {
          access_enc: string
          access_expires: string
          creator: string
          on_platform: Database["public"]["Enums"]["social_platform"]
          refresh_enc: string
          refresh_expires: string
        }
        Returns: undefined
      }
      valid_metrics: { Args: { m: Json }; Returns: boolean }
      valid_metrics_entry: { Args: { entry: Json }; Returns: boolean }
      valid_proposed_price: { Args: { price: number }; Returns: boolean }
      viewer_sees_creator_details: { Args: never; Returns: boolean }
      void_strike: {
        Args: { reason: string; strike: string }
        Returns: undefined
      }
      wallet_balance: {
        Args: { kind: string; person: string }
        Returns: number
      }
      withdraw_application: {
        Args: { application: string }
        Returns: undefined
      }
      withdraw_dispute: { Args: { dispute: string }; Returns: undefined }
      withdraw_from_engagement: {
        Args: { engagement: string }
        Returns: undefined
      }
      withdraw_rate_request: { Args: { request: string }; Returns: undefined }
      withdraw_rehire_offer: { Args: { offer: string }; Returns: undefined }
      write_audience_check: {
        Args: {
          actor: string
          check_source?: string
          creator: string
          follower_count: number
          on_platform: Database["public"]["Enums"]["social_platform"]
          recent_views: number[]
        }
        Returns: string
      }
      write_checkpoint_evidence: {
        Args: {
          captured_on: string
          confirmed_brief: boolean
          confirmed_started: boolean
          e: Database["public"]["Tables"]["engagements"]["Row"]
          file_ids: string[]
          h: Database["public"]["Tables"]["hire_checkpoints"]["Row"]
          k: Database["public"]["Tables"]["campaigns"]["Row"]
          links: string[]
          me: string
          metrics: Json
          note: string
          period_from: string
          period_to: string
        }
        Returns: string
      }
      write_dispute_statement: {
        Args: {
          author: string
          body: string
          dispute: string
          file_ids: string[]
          links: string[]
        }
        Returns: string
      }
    }
    Enums: {
      application_status:
        | "submitted"
        | "shortlisted"
        | "approved"
        | "rejected"
        | "withdrawn"
      campaign_report_reason:
        | "scam_or_fraud"
        | "banned_content"
        | "off_platform_contact"
        | "misleading"
        | "other"
      campaign_status:
        | "draft"
        | "pending_review"
        | "open"
        | "paused"
        | "closed"
        | "in_progress"
        | "completed"
        | "cancelled"
      deliverable_kind: "post" | "reel" | "story" | "video" | "short"
      engagement_status:
        | "awaiting_payment"
        | "funded"
        | "in_progress"
        | "submitted"
        | "accepted"
        | "denied"
        | "paid_out"
        | "disputed"
        | "auto_released"
        | "cancelled"
        | "refunded"
      follower_range: "1k_5k" | "5k_10k" | "10k_50k" | "50k_100k" | "100k_plus"
      hub_accent:
        | "violet"
        | "coral"
        | "lime"
        | "ocean"
        | "rose"
        | "amber"
        | "forest"
        | "ink"
      hub_theme: "porcelain" | "aurora" | "midnight" | "bold"
      hype_status:
        | "started"
        | "held"
        | "cleared"
        | "released_early"
        | "reversed"
        | "abandoned"
        | "needs_review"
      moderation_event_kind:
        | "strike"
        | "strike_voided"
        | "suspension_lifted"
        | "appeal_declined"
        | "portfolio_sample_hidden"
        | "cover_removed"
        | "rating_hidden"
        | "rating_unhidden"
        | "campaign_attachment_removed"
        | "hub_background_removed"
        | "proof_video_removed"
      notification_kind:
        | "application_received"
        | "application_updated"
        | "application_withdrawn"
        | "campaign_approved"
        | "campaign_sent_back"
        | "campaign_taken_down"
        | "application_shortlisted"
        | "application_hired"
        | "application_passed"
        | "hire_cancelled"
        | "verification_approved"
        | "verification_rejected"
        | "profile_hidden"
        | "profile_restored"
        | "hire_lapsed"
        | "new_message"
        | "appeal_answered"
        | "hire_funded"
        | "work_started"
        | "funded_hire_cancelled"
        | "engagement_settled"
        | "payout_paid"
        | "payout_failed"
        | "payout_rejected"
        | "payment_stranded"
        | "work_submitted"
        | "submission_denied"
        | "review_reminder"
        | "dispute_opened"
        | "dispute_statement"
        | "dispute_withdrawn"
        | "click_cap_reached"
        | "click_hold_started"
        | "clicks_stopped"
        | "identity_verified"
        | "identity_failed"
        | "identity_needs_review"
        | "kickoff_done"
        | "checkpoint_done"
        | "checkpoint_late"
        | "checkpoint_reminder"
        | "checkpoint_overdue"
        | "checkpoint_warning"
        | "checkpoint_dispute_available"
        | "portfolio_sample_hidden"
        | "cover_removed"
        | "feedback_shipped"
        | "audience_flagged"
        | "audience_cleared"
        | "audience_recheck_done"
        | "rating_requested"
        | "rating_revealed"
        | "rating_reply"
        | "rating_hidden"
        | "media_expiring"
        | "media_removed"
        | "campaign_attachment_removed"
        | "hype_received"
        | "hype_reversed"
        | "hype_debt_cleared"
        | "rate_request_received"
        | "rate_request_accepted"
        | "rate_request_declined"
        | "rate_request_lapsed"
        | "hub_background_removed"
        | "social_needs_reconnect"
        | "payout_reversed"
        | "wallet_paid_out"
        | "rehire_offer_received"
        | "rehire_offer_accepted"
        | "rehire_offer_declined"
        | "rehire_offer_lapsed"
        | "draft_submitted"
        | "draft_reminder"
        | "draft_approved"
        | "draft_changes_requested"
        | "draft_auto_approved"
      payment_model: "fixed" | "per_click"
      rate_request_status:
        | "pending"
        | "accepted"
        | "declined"
        | "lapsed"
        | "withdrawn"
      rating_report_reason: "abusive" | "untrue" | "contact_details" | "other"
      rehire_offer_status:
        | "pending"
        | "accepted"
        | "declined"
        | "lapsed"
        | "withdrawn"
      report_reason:
        | "inappropriate_photo"
        | "impersonation"
        | "spam_or_scam"
        | "other"
      social_platform: "instagram" | "tiktok" | "youtube" | "x"
      user_role: "business" | "influencer" | "admin"
      verification_status:
        | "pending"
        | "verified"
        | "rejected"
        | "expired"
        | "revoked"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      application_status: [
        "submitted",
        "shortlisted",
        "approved",
        "rejected",
        "withdrawn",
      ],
      campaign_report_reason: [
        "scam_or_fraud",
        "banned_content",
        "off_platform_contact",
        "misleading",
        "other",
      ],
      campaign_status: [
        "draft",
        "pending_review",
        "open",
        "paused",
        "closed",
        "in_progress",
        "completed",
        "cancelled",
      ],
      deliverable_kind: ["post", "reel", "story", "video", "short"],
      engagement_status: [
        "awaiting_payment",
        "funded",
        "in_progress",
        "submitted",
        "accepted",
        "denied",
        "paid_out",
        "disputed",
        "auto_released",
        "cancelled",
        "refunded",
      ],
      follower_range: ["1k_5k", "5k_10k", "10k_50k", "50k_100k", "100k_plus"],
      hub_accent: [
        "violet",
        "coral",
        "lime",
        "ocean",
        "rose",
        "amber",
        "forest",
        "ink",
      ],
      hub_theme: ["porcelain", "aurora", "midnight", "bold"],
      hype_status: [
        "started",
        "held",
        "cleared",
        "released_early",
        "reversed",
        "abandoned",
        "needs_review",
      ],
      moderation_event_kind: [
        "strike",
        "strike_voided",
        "suspension_lifted",
        "appeal_declined",
        "portfolio_sample_hidden",
        "cover_removed",
        "rating_hidden",
        "rating_unhidden",
        "campaign_attachment_removed",
        "hub_background_removed",
        "proof_video_removed",
      ],
      notification_kind: [
        "application_received",
        "application_updated",
        "application_withdrawn",
        "campaign_approved",
        "campaign_sent_back",
        "campaign_taken_down",
        "application_shortlisted",
        "application_hired",
        "application_passed",
        "hire_cancelled",
        "verification_approved",
        "verification_rejected",
        "profile_hidden",
        "profile_restored",
        "hire_lapsed",
        "new_message",
        "appeal_answered",
        "hire_funded",
        "work_started",
        "funded_hire_cancelled",
        "engagement_settled",
        "payout_paid",
        "payout_failed",
        "payout_rejected",
        "payment_stranded",
        "work_submitted",
        "submission_denied",
        "review_reminder",
        "dispute_opened",
        "dispute_statement",
        "dispute_withdrawn",
        "click_cap_reached",
        "click_hold_started",
        "clicks_stopped",
        "identity_verified",
        "identity_failed",
        "identity_needs_review",
        "kickoff_done",
        "checkpoint_done",
        "checkpoint_late",
        "checkpoint_reminder",
        "checkpoint_overdue",
        "checkpoint_warning",
        "checkpoint_dispute_available",
        "portfolio_sample_hidden",
        "cover_removed",
        "feedback_shipped",
        "audience_flagged",
        "audience_cleared",
        "audience_recheck_done",
        "rating_requested",
        "rating_revealed",
        "rating_reply",
        "rating_hidden",
        "media_expiring",
        "media_removed",
        "campaign_attachment_removed",
        "hype_received",
        "hype_reversed",
        "hype_debt_cleared",
        "rate_request_received",
        "rate_request_accepted",
        "rate_request_declined",
        "rate_request_lapsed",
        "hub_background_removed",
        "social_needs_reconnect",
        "payout_reversed",
        "wallet_paid_out",
        "rehire_offer_received",
        "rehire_offer_accepted",
        "rehire_offer_declined",
        "rehire_offer_lapsed",
        "draft_submitted",
        "draft_reminder",
        "draft_approved",
        "draft_changes_requested",
        "draft_auto_approved",
      ],
      payment_model: ["fixed", "per_click"],
      rate_request_status: [
        "pending",
        "accepted",
        "declined",
        "lapsed",
        "withdrawn",
      ],
      rating_report_reason: ["abusive", "untrue", "contact_details", "other"],
      rehire_offer_status: [
        "pending",
        "accepted",
        "declined",
        "lapsed",
        "withdrawn",
      ],
      report_reason: [
        "inappropriate_photo",
        "impersonation",
        "spam_or_scam",
        "other",
      ],
      social_platform: ["instagram", "tiktok", "youtube", "x"],
      user_role: ["business", "influencer", "admin"],
      verification_status: [
        "pending",
        "verified",
        "rejected",
        "expired",
        "revoked",
      ],
    },
  },
} as const

