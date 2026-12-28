export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      admin_management_history: {
        Row: {
          actor_id: string | null;
          after_data: Json | null;
          before_data: Json | null;
          created_at: string;
          entity: string;
          entity_id: string;
          id: string;
          operation: string;
          reason: string | null;
        };
        Insert: {
          actor_id?: string | null;
          after_data?: Json | null;
          before_data?: Json | null;
          created_at?: string;
          entity: string;
          entity_id: string;
          id?: string;
          operation: string;
          reason?: string | null;
        };
        Update: {
          actor_id?: string | null;
          after_data?: Json | null;
          before_data?: Json | null;
          created_at?: string;
          entity?: string;
          entity_id?: string;
          id?: string;
          operation?: string;
          reason?: string | null;
        };
        Relationships: [];
      };
      agreement_installments: {
        Row: {
          agreement_id: string;
          amount_cents: number;
          boleto_url: string | null;
          digitable_line: string | null;
          due_on: string;
          id: string;
          is_entry: boolean;
          late_charges_cents: number;
          number: number;
          paid_amount_cents: number | null;
          paid_at: string | null;
          paid_method: string | null;
          payment_version: number;
          pix_charge_id: string | null;
          pix_copy_paste: string | null;
          pix_expires_at: string | null;
          status: string;
          store_id: string;
        };
        Insert: {
          agreement_id: string;
          amount_cents: number;
          boleto_url?: string | null;
          digitable_line?: string | null;
          due_on: string;
          id?: string;
          is_entry?: boolean;
          late_charges_cents?: number;
          number: number;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          paid_method?: string | null;
          payment_version?: number;
          pix_charge_id?: string | null;
          pix_copy_paste?: string | null;
          pix_expires_at?: string | null;
          status?: string;
          store_id: string;
        };
        Update: {
          agreement_id?: string;
          amount_cents?: number;
          boleto_url?: string | null;
          digitable_line?: string | null;
          due_on?: string;
          id?: string;
          is_entry?: boolean;
          late_charges_cents?: number;
          number?: number;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          paid_method?: string | null;
          payment_version?: number;
          pix_charge_id?: string | null;
          pix_copy_paste?: string | null;
          pix_expires_at?: string | null;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agreement_installments_agreement_id_fkey";
            columns: ["agreement_id"];
            referencedRelation: "agreements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agreement_installments_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      agreement_items: {
        Row: {
          agreement_id: string;
          amount_cents: number;
          installment_id: string;
          late_charges_cents: number;
          previous_status: string;
          store_share_cents: number;
        };
        Insert: {
          agreement_id: string;
          amount_cents: number;
          installment_id: string;
          late_charges_cents: number;
          previous_status: string;
          store_share_cents: number;
        };
        Update: {
          agreement_id?: string;
          amount_cents?: number;
          installment_id?: string;
          late_charges_cents?: number;
          previous_status?: string;
          store_share_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "agreement_items_agreement_id_fkey";
            columns: ["agreement_id"];
            referencedRelation: "agreements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agreement_items_installment_id_fkey";
            columns: ["installment_id"];
            referencedRelation: "installments";
            referencedColumns: ["id"];
          },
        ];
      };
      agreement_proposals: {
        Row: {
          answered_at: string | null;
          created_at: string;
          created_by: string | null;
          discount_bps: number;
          entry_cents: number;
          expires_at: string;
          first_due_on: string;
          id: string;
          installment_count: number;
          installment_ids: string[];
          note: string | null;
          origin: string;
          part_cents: number;
          sale_id: string;
          status: string;
          store_id: string;
          total_cents: number;
        };
        Insert: {
          answered_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          discount_bps: number;
          entry_cents: number;
          expires_at?: string;
          first_due_on: string;
          id?: string;
          installment_count: number;
          installment_ids: string[];
          note?: string | null;
          origin?: string;
          part_cents: number;
          sale_id: string;
          status?: string;
          store_id: string;
          total_cents: number;
        };
        Update: {
          answered_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          discount_bps?: number;
          entry_cents?: number;
          expires_at?: string;
          first_due_on?: string;
          id?: string;
          installment_count?: number;
          installment_ids?: string[];
          note?: string | null;
          origin?: string;
          part_cents?: number;
          sale_id?: string;
          status?: string;
          store_id?: string;
          total_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "agreement_proposals_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agreement_proposals_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      agreements: {
        Row: {
          cancelled_at: string | null;
          created_at: string;
          created_by: string | null;
          discount_cents: number;
          entry_cents: number;
          id: string;
          installment_count: number;
          late_charges_cents: number;
          note: string | null;
          original_cents: number;
          sale_id: string;
          status: string;
          store_id: string;
          store_share_cents: number;
          total_cents: number;
        };
        Insert: {
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          discount_cents: number;
          entry_cents?: number;
          id?: string;
          installment_count: number;
          late_charges_cents: number;
          note?: string | null;
          original_cents: number;
          sale_id: string;
          status?: string;
          store_id: string;
          store_share_cents: number;
          total_cents: number;
        };
        Update: {
          cancelled_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          discount_cents?: number;
          entry_cents?: number;
          id?: string;
          installment_count?: number;
          late_charges_cents?: number;
          note?: string | null;
          original_cents?: number;
          sale_id?: string;
          status?: string;
          store_id?: string;
          store_share_cents?: number;
          total_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "agreements_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "agreements_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      application_ai_reviews: {
        Row: {
          application_id: string;
          auto_result: string | null;
          created_at: string;
          document_findings: Json;
          documents_ok: boolean;
          documents_read_complete: boolean;
          model: string;
          points: Json;
          recommendation: string;
          store_id: string;
          summary: string;
        };
        Insert: {
          application_id: string;
          auto_result?: string | null;
          created_at?: string;
          document_findings?: Json;
          documents_ok?: boolean;
          documents_read_complete?: boolean;
          model: string;
          points?: Json;
          recommendation: string;
          store_id: string;
          summary: string;
        };
        Update: {
          application_id?: string;
          auto_result?: string | null;
          created_at?: string;
          document_findings?: Json;
          documents_ok?: boolean;
          documents_read_complete?: boolean;
          model?: string;
          points?: Json;
          recommendation?: string;
          store_id?: string;
          summary?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_ai_reviews_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_ai_reviews_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      application_assignments: {
        Row: {
          application_id: string;
          assigned_at: string;
          assigned_by: string | null;
          store_id: string;
          user_id: string;
        };
        Insert: {
          application_id: string;
          assigned_at?: string;
          assigned_by?: string | null;
          store_id: string;
          user_id: string;
        };
        Update: {
          application_id?: string;
          assigned_at?: string;
          assigned_by?: string | null;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_assignments_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      application_checklists: {
        Row: {
          application_id: string;
          items: string[];
          store_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          application_id: string;
          items?: string[];
          store_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          application_id?: string;
          items?: string[];
          store_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "application_checklists_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      application_decisions: {
        Row: {
          action: string;
          application_id: string;
          approved_addon_rate_bps: number | null;
          approved_entry_cents: number | null;
          approved_installment_cents: number | null;
          approved_installment_count: number | null;
          approved_payment_frequency: string | null;
          approved_sale_amount_cents: number | null;
          approved_total_installments_cents: number | null;
          created_at: string;
          id: string;
          operator_id: string | null;
          pricing_version: number;
          reason: string | null;
          requested_documents: string[];
          store_id: string;
          valid_until: string | null;
        };
        Insert: {
          action: string;
          application_id: string;
          approved_addon_rate_bps?: number | null;
          approved_entry_cents?: number | null;
          approved_installment_cents?: number | null;
          approved_installment_count?: number | null;
          approved_payment_frequency?: string | null;
          approved_sale_amount_cents?: number | null;
          approved_total_installments_cents?: number | null;
          created_at?: string;
          id?: string;
          operator_id?: string | null;
          pricing_version?: number;
          reason?: string | null;
          requested_documents?: string[];
          store_id: string;
          valid_until?: string | null;
        };
        Update: {
          action?: string;
          application_id?: string;
          approved_addon_rate_bps?: number | null;
          approved_entry_cents?: number | null;
          approved_installment_cents?: number | null;
          approved_installment_count?: number | null;
          approved_payment_frequency?: string | null;
          approved_sale_amount_cents?: number | null;
          approved_total_installments_cents?: number | null;
          created_at?: string;
          id?: string;
          operator_id?: string | null;
          pricing_version?: number;
          reason?: string | null;
          requested_documents?: string[];
          store_id?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "application_decisions_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "decisions_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      application_documents: {
        Row: {
          active: boolean;
          additional_statement_months: string[];
          application_id: string;
          created_at: string;
          document_type: string;
          file_name: string;
          file_size_bytes: number;
          id: string;
          mime_type: string;
          object_path: string;
          statement_month: string | null;
          storage_removed_at: string | null;
          store_id: string;
          uploaded_by: string;
        };
        Insert: {
          active?: boolean;
          additional_statement_months?: string[];
          application_id: string;
          created_at?: string;
          document_type: string;
          file_name: string;
          file_size_bytes: number;
          id?: string;
          mime_type: string;
          object_path: string;
          statement_month?: string | null;
          storage_removed_at?: string | null;
          store_id: string;
          uploaded_by: string;
        };
        Update: {
          active?: boolean;
          additional_statement_months?: string[];
          application_id?: string;
          created_at?: string;
          document_type?: string;
          file_name?: string;
          file_size_bytes?: number;
          id?: string;
          mime_type?: string;
          object_path?: string;
          statement_month?: string | null;
          storage_removed_at?: string | null;
          store_id?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_documents_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "documents_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      application_messages: {
        Row: {
          application_id: string;
          author_id: string;
          author_side: string;
          body: string;
          created_at: string;
          id: string;
          store_id: string;
        };
        Insert: {
          application_id: string;
          author_id: string;
          author_side: string;
          body: string;
          created_at?: string;
          id?: string;
          store_id: string;
        };
        Update: {
          application_id?: string;
          author_id?: string;
          author_side?: string;
          body?: string;
          created_at?: string;
          id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_messages_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "application_messages_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      application_notes: {
        Row: {
          application_id: string;
          author_id: string | null;
          body: string;
          created_at: string;
          id: string;
          store_id: string;
        };
        Insert: {
          application_id: string;
          author_id?: string | null;
          body: string;
          created_at?: string;
          id?: string;
          store_id: string;
        };
        Update: {
          application_id?: string;
          author_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_notes_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      application_ratings: {
        Row: {
          application_id: string;
          comment: string | null;
          created_at: string;
          created_by: string | null;
          rating: number;
          store_id: string;
        };
        Insert: {
          application_id: string;
          comment?: string | null;
          created_at?: string;
          created_by?: string | null;
          rating: number;
          store_id: string;
        };
        Update: {
          application_id?: string;
          comment?: string | null;
          created_at?: string;
          created_by?: string | null;
          rating?: number;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "application_ratings_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      applications: {
        Row: {
          archived_at: string | null;
          consent_at: string | null;
          created_at: string;
          created_by: string | null;
          customer_id: string;
          customer_waiting: boolean;
          discarded_at: string | null;
          field_agent_id: string | null;
          id: string;
          operator_priority: boolean;
          phone_unit_id: string | null;
          product_id: string | null;
          origin: string;
          proposed_entry_cents: number;
          proposed_first_due_on: string;
          proposed_installment_cents: number;
          proposed_installment_count: number;
          proposed_payment_frequency: string;
          proposed_cash_price_cents: number | null;
          proposed_commission_rate_bps: number | null;
          proposed_sale_amount_cents: number;
          protocol: string;
          request_key: string;
          sale_description: string | null;
          status: string;
          store_id: string;
          store_notes: string | null;
          submitted_at: string | null;
          updated_at: string;
          variant_id: string | null;
        };
        Insert: {
          archived_at?: string | null;
          consent_at?: string | null;
          created_at?: string;
          created_by: string;
          customer_id: string;
          customer_waiting?: boolean;
          discarded_at?: string | null;
          field_agent_id?: string | null;
          id?: string;
          operator_priority?: boolean;
          phone_unit_id?: string | null;
          product_id?: string | null;
          origin?: string;
          proposed_entry_cents?: number;
          proposed_first_due_on: string;
          proposed_installment_cents: number;
          proposed_installment_count: number;
          proposed_payment_frequency?: string;
          proposed_cash_price_cents?: number | null;
          proposed_commission_rate_bps?: number | null;
          proposed_sale_amount_cents: number;
          protocol?: string;
          request_key: string;
          sale_description?: string | null;
          status?: string;
          store_id: string;
          store_notes?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
          variant_id?: string | null;
        };
        Update: {
          archived_at?: string | null;
          consent_at?: string | null;
          created_at?: string;
          created_by?: string;
          customer_id?: string;
          customer_waiting?: boolean;
          discarded_at?: string | null;
          field_agent_id?: string | null;
          id?: string;
          operator_priority?: boolean;
          phone_unit_id?: string | null;
          product_id?: string | null;
          origin?: string;
          proposed_entry_cents?: number;
          proposed_first_due_on?: string;
          proposed_installment_cents?: number;
          proposed_installment_count?: number;
          proposed_payment_frequency?: string;
          proposed_cash_price_cents?: number | null;
          proposed_commission_rate_bps?: number | null;
          proposed_sale_amount_cents?: number;
          protocol?: string;
          request_key?: string;
          sale_description?: string | null;
          status?: string;
          store_id?: string;
          store_notes?: string | null;
          submitted_at?: string | null;
          updated_at?: string;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "applications_customer_same_store";
            columns: ["customer_id", "store_id"];
            referencedRelation: "customers";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "applications_field_agent_id_fkey";
            columns: ["field_agent_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "applications_product_fk";
            columns: ["product_id", "store_id"];
            referencedRelation: "store_products";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "applications_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_phone_unit_id_fkey";
            columns: ["phone_unit_id"];
            referencedRelation: "store_phone_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "applications_variant_fk";
            columns: ["variant_id", "product_id"];
            referencedRelation: "product_variants";
            referencedColumns: ["id", "product_id"];
          },
        ];
      };
      approval_reminders: {
        Row: {
          application_id: string;
          sent_at: string;
        };
        Insert: {
          application_id: string;
          sent_at?: string;
        };
        Update: {
          application_id?: string;
          sent_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "approval_reminders_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
        ];
      };
      asaas_operations: {
        Row: {
          amount_cents: number;
          billing_type: string | null;
          created_at: string;
          creator: string;
          customer_id: string | null;
          environment: string;
          external_reference: string;
          id: string;
          kind: string;
          operation_key: string;
          pix_end_to_end_id: string | null;
          remote_id: string | null;
          request_hash: string;
          result: Json;
          state: string;
          store_id: string;
          target_reference: string;
          transfer_fee_cents: number | null;
          transfer_fee_recorded_at: string | null;
          updated_at: string;
        };
        Insert: {
          amount_cents: number;
          billing_type?: string | null;
          created_at?: string;
          creator?: string;
          customer_id?: string | null;
          environment: string;
          external_reference: string;
          id?: string;
          kind: string;
          operation_key: string;
          pix_end_to_end_id?: string | null;
          remote_id?: string | null;
          request_hash: string;
          result?: Json;
          state?: string;
          store_id: string;
          target_reference: string;
          transfer_fee_cents?: number | null;
          transfer_fee_recorded_at?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          billing_type?: string | null;
          created_at?: string;
          creator?: string;
          customer_id?: string | null;
          environment?: string;
          external_reference?: string;
          id?: string;
          kind?: string;
          operation_key?: string;
          pix_end_to_end_id?: string | null;
          remote_id?: string | null;
          request_hash?: string;
          result?: Json;
          state?: string;
          store_id?: string;
          target_reference?: string;
          transfer_fee_cents?: number | null;
          transfer_fee_recorded_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "asaas_operations_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      asaas_receipts: {
        Row: {
          environment: string;
          fee_cents: number;
          gross_cents: number;
          net_cents: number;
          operation_id: string | null;
          payment_id: string;
          received_at: string;
        };
        Insert: {
          environment: string;
          fee_cents: number;
          gross_cents: number;
          net_cents: number;
          operation_id: string | null;
          payment_id: string;
          received_at: string;
        };
        Update: {
          environment?: string;
          fee_cents?: number;
          gross_cents?: number;
          net_cents?: number;
          operation_id?: string | null;
          payment_id?: string;
          received_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "asaas_receipts_operation_id_fkey";
            columns: ["operation_id"];
            referencedRelation: "asaas_operations";
            referencedColumns: ["id"];
          },
        ];
      };
      asaas_webhook_log: {
        Row: {
          event_id: string;
          event_type: string;
          outcome: string | null;
          processed_at: string | null;
          queued_at: string | null;
          received_at: string;
          remote_id: string;
        };
        Insert: {
          event_id: string;
          event_type: string;
          outcome?: string | null;
          processed_at?: string | null;
          queued_at?: string | null;
          received_at?: string;
          remote_id: string;
        };
        Update: {
          event_id?: string;
          event_type?: string;
          outcome?: string | null;
          processed_at?: string | null;
          queued_at?: string | null;
          received_at?: string;
          remote_id?: string;
        };
        Relationships: [];
      };
      asaas_webhook_anomalies: {
        Row: {
          created_at: string;
          details: Json;
          event_id: string;
          id: string;
          reason: string;
          received_event_type: string;
          received_remote_id: string;
          recorded_event_type: string;
          recorded_remote_id: string;
        };
        Insert: {
          created_at?: string;
          details?: Json;
          event_id: string;
          id?: string;
          reason: string;
          received_event_type: string;
          received_remote_id: string;
          recorded_event_type: string;
          recorded_remote_id: string;
        };
        Update: {
          created_at?: string;
          details?: Json;
          event_id?: string;
          id?: string;
          reason?: string;
          received_event_type?: string;
          received_remote_id?: string;
          recorded_event_type?: string;
          recorded_remote_id?: string;
        };
        Relationships: [];
      };
      audit_events: {
        Row: {
          actor_id: string | null;
          application_id: string | null;
          created_at: string;
          details: Json;
          event_type: string;
          id: string;
          store_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          application_id?: string | null;
          created_at?: string;
          details?: Json;
          event_type: string;
          id?: string;
          store_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          application_id?: string | null;
          created_at?: string;
          details?: Json;
          event_type?: string;
          id?: string;
          store_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "audit_events_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      bank_charge_history: {
        Row: {
          amount_cents: number;
          charge_id: string;
          created_at: string;
          expires_at: string | null;
          store_id: string;
          target_id: string;
          target_kind: string;
        };
        Insert: {
          amount_cents: number;
          charge_id: string;
          created_at?: string;
          expires_at?: string | null;
          store_id: string;
          target_id: string;
          target_kind: string;
        };
        Update: {
          amount_cents?: number;
          charge_id?: string;
          created_at?: string;
          expires_at?: string | null;
          store_id?: string;
          target_id?: string;
          target_kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bank_charge_history_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      bureau_consultations: {
        Row: {
          application_id: string | null;
          cached_at: string | null;
          cep: string | null;
          charged_cents: number;
          consent_at: string | null;
          created_at: string;
          document: string;
          document_type: string;
          error_code: string | null;
          finished_at: string | null;
          id: string;
          item_prices: Json;
          items: string[];
          provider_cost_cents: number;
          provider_id: string | null;
          provider_ref: string | null;
          provider_request_started_at: string | null;
          purpose: string | null;
          refunded_cents: number;
          requested_by: string;
          results: Json | null;
          reused_from: string | null;
          sandbox: boolean;
          source: string;
          status: string;
          store_id: string | null;
        };
        Insert: {
          application_id?: string | null;
          cached_at?: string | null;
          cep?: string | null;
          charged_cents?: number;
          consent_at?: string | null;
          created_at?: string;
          document: string;
          document_type: string;
          error_code?: string | null;
          finished_at?: string | null;
          id?: string;
          item_prices: Json;
          items: string[];
          provider_cost_cents?: number;
          provider_id?: string | null;
          provider_ref?: string | null;
          provider_request_started_at?: string | null;
          purpose?: string | null;
          refunded_cents?: number;
          requested_by: string;
          results?: Json | null;
          reused_from?: string | null;
          sandbox?: boolean;
          source: string;
          status?: string;
          store_id?: string | null;
        };
        Update: {
          application_id?: string | null;
          cached_at?: string | null;
          cep?: string | null;
          charged_cents?: number;
          consent_at?: string | null;
          created_at?: string;
          document?: string;
          document_type?: string;
          error_code?: string | null;
          finished_at?: string | null;
          id?: string;
          item_prices?: Json;
          items?: string[];
          provider_cost_cents?: number;
          provider_id?: string | null;
          provider_ref?: string | null;
          provider_request_started_at?: string | null;
          purpose?: string | null;
          refunded_cents?: number;
          requested_by?: string;
          results?: Json | null;
          reused_from?: string | null;
          sandbox?: boolean;
          source?: string;
          status?: string;
          store_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bureau_consultations_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bureau_consultations_reused_from_fkey";
            columns: ["reused_from"];
            referencedRelation: "bureau_consultations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bureau_consultations_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      bureau_items: {
        Row: {
          active: boolean;
          code: string;
          documents: string[];
          name: string;
          price_cents: number;
          requires_cep: boolean;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          code: string;
          documents?: string[];
          name: string;
          price_cents: number;
          requires_cep?: boolean;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          documents?: string[];
          name?: string;
          price_cents?: number;
          requires_cep?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      case_followup_decisions: {
        Row: {
          balance_cents: number;
          created_at: string;
          created_by: string;
          id: string;
          outcome: string;
          public_message: string;
          reason: string;
          request_id: string;
        };
        Insert: {
          balance_cents: number;
          created_at?: string;
          created_by: string;
          id?: string;
          outcome: string;
          public_message: string;
          reason: string;
          request_id: string;
        };
        Update: {
          balance_cents?: number;
          created_at?: string;
          created_by?: string;
          id?: string;
          outcome?: string;
          public_message?: string;
          reason?: string;
          request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "case_followup_decisions_request_id_fkey";
            columns: ["request_id"];
            referencedRelation: "customer_renegotiation_requests";
            referencedColumns: ["request_id"];
          },
        ];
      };
      case_followup_updates: {
        Row: {
          created_at: string;
          created_by: string;
          event_id: string;
          id: string;
          notes: string;
          public_message: string | null;
          request_key: string;
          status: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          event_id: string;
          id?: string;
          notes: string;
          public_message?: string | null;
          request_key: string;
          status: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          event_id?: string;
          id?: string;
          notes?: string;
          public_message?: string | null;
          request_key?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "case_followup_updates_event_id_fkey";
            columns: ["event_id"];
            referencedRelation: "store_aftersale_events";
            referencedColumns: ["id"];
          },
        ];
      };
      collection_contacts: {
        Row: {
          broken_notified_at: string | null;
          channel: string;
          created_at: string;
          created_by: string | null;
          id: string;
          installment_id: string | null;
          note: string | null;
          outcome: string;
          promise_close_reason: string | null;
          promise_closed_at: string | null;
          promise_closed_by: string | null;
          promise_reminded_at: string | null;
          promise_status: string;
          promised_on: string | null;
          sale_id: string;
          store_id: string;
        };
        Insert: {
          broken_notified_at?: string | null;
          channel: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          installment_id?: string | null;
          note?: string | null;
          outcome: string;
          promise_close_reason?: string | null;
          promise_closed_at?: string | null;
          promise_closed_by?: string | null;
          promise_reminded_at?: string | null;
          promise_status?: string;
          promised_on?: string | null;
          sale_id: string;
          store_id: string;
        };
        Update: {
          broken_notified_at?: string | null;
          channel?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          installment_id?: string | null;
          note?: string | null;
          outcome?: string;
          promise_close_reason?: string | null;
          promise_closed_at?: string | null;
          promise_closed_by?: string | null;
          promise_reminded_at?: string | null;
          promise_status?: string;
          promised_on?: string | null;
          sale_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "collection_contacts_installment_id_fkey";
            columns: ["installment_id"];
            referencedRelation: "installments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "collection_contacts_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      collection_send_claims: {
        Row: {
          channel: string;
          created_at: string;
          day: string;
          sale_id: string;
        };
        Insert: {
          channel: string;
          created_at?: string;
          day: string;
          sale_id: string;
        };
        Update: {
          channel?: string;
          created_at?: string;
          day?: string;
          sale_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "collection_send_claims_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      contact_optouts: {
        Row: {
          channel: string;
          cpf: string;
          created_at: string;
          created_by: string | null;
          reason: string | null;
        };
        Insert: {
          channel: string;
          cpf: string;
          created_at?: string;
          created_by?: string | null;
          reason?: string | null;
        };
        Update: {
          channel?: string;
          cpf?: string;
          created_at?: string;
          created_by?: string | null;
          reason?: string | null;
        };
        Relationships: [];
      };
      contract_reminders: {
        Row: {
          id: string;
          sale_id: string;
          sent_at: string;
        };
        Insert: {
          id?: string;
          sale_id: string;
          sent_at?: string;
        };
        Update: {
          id?: string;
          sale_id?: string;
          sent_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "contract_reminders_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      contract_templates: {
        Row: {
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          version: number;
        };
        Insert: {
          body: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          version: number;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          version?: number;
        };
        Relationships: [];
      };
      cpf_credit_limits: {
        Row: {
          cpf: string;
          limit_cents: number;
          reason: string | null;
          set_at: string;
          set_by: string | null;
        };
        Insert: {
          cpf: string;
          limit_cents: number;
          reason?: string | null;
          set_at?: string;
          set_by?: string | null;
        };
        Update: {
          cpf?: string;
          limit_cents?: number;
          reason?: string | null;
          set_at?: string;
          set_by?: string | null;
        };
        Relationships: [];
      };
      cpf_identity_links: {
        Row: {
          cpf_a: string;
          cpf_b: string;
          created_at: string;
          created_by: string;
          id: string;
          reason: string;
        };
        Insert: {
          cpf_a: string;
          cpf_b: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          reason: string;
        };
        Update: {
          cpf_a?: string;
          cpf_b?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          reason?: string;
        };
        Relationships: [];
      };
      cpf_preapprovals: {
        Row: {
          amount_cents: number;
          cpf: string;
          created_at: string;
          created_by: string | null;
          id: string;
          max_installments: number | null;
          note: string | null;
          reminded_at: string | null;
          revoked_at: string | null;
          revoked_by: string | null;
          valid_until: string;
        };
        Insert: {
          amount_cents: number;
          cpf: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          max_installments?: number | null;
          note?: string | null;
          reminded_at?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          valid_until: string;
        };
        Update: {
          amount_cents?: number;
          cpf?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          max_installments?: number | null;
          note?: string | null;
          reminded_at?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          valid_until?: string;
        };
        Relationships: [];
      };
      cpf_restrictions: {
        Row: {
          cpf: string;
          created_at: string;
          created_by: string | null;
          id: string;
          reason: string;
          removed_at: string | null;
          removed_by: string | null;
          removed_reason: string | null;
        };
        Insert: {
          cpf: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          reason: string;
          removed_at?: string | null;
          removed_by?: string | null;
          removed_reason?: string | null;
        };
        Update: {
          cpf?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          reason?: string;
          removed_at?: string | null;
          removed_by?: string | null;
          removed_reason?: string | null;
        };
        Relationships: [];
      };
      customer_activity_preferences: {
        Row: {
          archived_at: string | null;
          cpf: string;
          event_at: string;
          event_key: string;
          read_at: string | null;
        };
        Insert: {
          archived_at?: string | null;
          cpf: string;
          event_at: string;
          event_key: string;
          read_at?: string | null;
        };
        Update: {
          archived_at?: string | null;
          cpf?: string;
          event_at?: string;
          event_key?: string;
          read_at?: string | null;
        };
        Relationships: [];
      };
      customer_announcements: {
        Row: {
          body: string;
          created_at: string;
          created_by: string;
          id: string;
          title: string;
          tone: string;
          visible_from: string;
          visible_until: string | null;
        };
        Insert: {
          body: string;
          created_at?: string;
          created_by: string;
          id?: string;
          title: string;
          tone?: string;
          visible_from?: string;
          visible_until?: string | null;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          title?: string;
          tone?: string;
          visible_from?: string;
          visible_until?: string | null;
        };
        Relationships: [];
      };
      customer_contact_changes: {
        Row: {
          actor_id: string | null;
          attempts: number;
          channel: string | null;
          code_hash: string | null;
          cpf: string;
          created_at: string;
          customer_id: string;
          delivery: string;
          evidence_reference: string | null;
          expires_at: string;
          finished_at: string | null;
          id: string;
          new_value: string | null;
          old_code_hash: string | null;
          old_contacts: Json;
          prepared_at: string | null;
          reason: string | null;
          recovery_token_hash: string | null;
          session_hash: string | null;
          status: string;
          verification_method: string | null;
        };
        Insert: {
          actor_id?: string | null;
          attempts?: number;
          channel?: string | null;
          code_hash?: string | null;
          cpf: string;
          created_at?: string;
          customer_id: string;
          delivery?: string;
          evidence_reference?: string | null;
          expires_at?: string;
          finished_at?: string | null;
          id?: string;
          new_value?: string | null;
          old_code_hash?: string | null;
          old_contacts?: Json;
          prepared_at?: string | null;
          reason?: string | null;
          recovery_token_hash?: string | null;
          session_hash?: string | null;
          status?: string;
          verification_method?: string | null;
        };
        Update: {
          actor_id?: string | null;
          attempts?: number;
          channel?: string | null;
          code_hash?: string | null;
          cpf?: string;
          created_at?: string;
          customer_id?: string;
          delivery?: string;
          evidence_reference?: string | null;
          expires_at?: string;
          finished_at?: string | null;
          id?: string;
          new_value?: string | null;
          old_code_hash?: string | null;
          old_contacts?: Json;
          prepared_at?: string | null;
          reason?: string | null;
          recovery_token_hash?: string | null;
          session_hash?: string | null;
          status?: string;
          verification_method?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_contact_changes_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_login_codes: {
        Row: {
          attempts: number;
          code_hash: string;
          cpf: string;
          created_at: string;
          expires_at: string;
          id: string;
          used_at: string | null;
        };
        Insert: {
          attempts?: number;
          code_hash: string;
          cpf: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          used_at?: string | null;
        };
        Update: {
          attempts?: number;
          code_hash?: string;
          cpf?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          used_at?: string | null;
        };
        Relationships: [];
      };
      customer_login_links: {
        Row: {
          cpf: string;
          created_at: string;
          expires_at: string;
          id: string;
          token_hash: string;
          used_at: string | null;
        };
        Insert: {
          cpf: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          token_hash: string;
          used_at?: string | null;
        };
        Update: {
          cpf?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          token_hash?: string;
          used_at?: string | null;
        };
        Relationships: [];
      };
      customer_login_origin_limits: {
        Row: {
          last_seen_at: string;
          origin_hash: string;
          request_count: number;
          scope: string;
          window_started_at: string;
        };
        Insert: {
          last_seen_at?: string;
          origin_hash: string;
          request_count: number;
          scope: string;
          window_started_at: string;
        };
        Update: {
          last_seen_at?: string;
          origin_hash?: string;
          request_count?: number;
          scope?: string;
          window_started_at?: string;
        };
        Relationships: [];
      };
      customer_notices: {
        Row: {
          cpf: string;
          created_at: string;
          delivered_at: string | null;
          details: Json;
          id: string;
          kind: string;
        };
        Insert: {
          cpf: string;
          created_at?: string;
          delivered_at?: string | null;
          details?: Json;
          id?: string;
          kind: string;
        };
        Update: {
          cpf?: string;
          created_at?: string;
          delivered_at?: string | null;
          details?: Json;
          id?: string;
          kind?: string;
        };
        Relationships: [];
      };
      customer_notice_deliveries: {
        Row: {
          attempt_count: number;
          channel: string;
          claimed_at: string | null;
          completed_at: string | null;
          last_error: string | null;
          next_attempt_at: string | null;
          notice_id: string;
          status: string;
        };
        Insert: {
          attempt_count?: number;
          channel: string;
          claimed_at?: string | null;
          completed_at?: string | null;
          last_error?: string | null;
          next_attempt_at?: string | null;
          notice_id: string;
          status?: string;
        };
        Update: {
          attempt_count?: number;
          channel?: string;
          claimed_at?: string | null;
          completed_at?: string | null;
          last_error?: string | null;
          next_attempt_at?: string | null;
          notice_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_notice_deliveries_notice_id_fkey";
            columns: ["notice_id"];
            referencedRelation: "customer_notices";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_passkeys: {
        Row: {
          counter: number;
          cpf: string;
          created_at: string;
          credential_id: string;
          device_name: string | null;
          id: string;
          last_used_at: string | null;
          public_key: string;
          transports: string[];
        };
        Insert: {
          counter?: number;
          cpf: string;
          created_at?: string;
          credential_id: string;
          device_name?: string | null;
          id?: string;
          last_used_at?: string | null;
          public_key: string;
          transports?: string[];
        };
        Update: {
          counter?: number;
          cpf?: string;
          created_at?: string;
          credential_id?: string;
          device_name?: string | null;
          id?: string;
          last_used_at?: string | null;
          public_key?: string;
          transports?: string[];
        };
        Relationships: [];
      };
      customer_portal_links: {
        Row: {
          created_at: string;
          created_by: string | null;
          expires_at: string;
          id: string;
          last_viewed_at: string | null;
          revoked_at: string | null;
          sale_id: string;
          store_id: string;
          token_hash: string;
          view_count: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          expires_at: string;
          id?: string;
          last_viewed_at?: string | null;
          revoked_at?: string | null;
          sale_id: string;
          store_id: string;
          token_hash: string;
          view_count?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          id?: string;
          last_viewed_at?: string | null;
          revoked_at?: string | null;
          sale_id?: string;
          store_id?: string;
          token_hash?: string;
          view_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "customer_portal_links_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_portal_links_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_purchase_interests: {
        Row: {
          amount_cents: number;
          contact_name: string;
          contact_phone: string;
          contact_shared_at: string;
          cpf: string;
          created_at: string;
          description: string;
          entry_cents: number;
          id: string;
          installment_count: number;
          next_contact_on: string | null;
          payment_frequency: string;
          request_key: string;
          stage: string;
          store_id: string;
          updated_at: string;
        };
        Insert: {
          amount_cents: number;
          contact_name: string;
          contact_phone: string;
          contact_shared_at?: string;
          cpf: string;
          created_at?: string;
          description: string;
          entry_cents: number;
          id?: string;
          installment_count: number;
          next_contact_on?: string | null;
          payment_frequency: string;
          request_key: string;
          stage?: string;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          contact_name?: string;
          contact_phone?: string;
          contact_shared_at?: string;
          cpf?: string;
          created_at?: string;
          description?: string;
          entry_cents?: number;
          id?: string;
          installment_count?: number;
          next_contact_on?: string | null;
          payment_frequency?: string;
          request_key?: string;
          stage?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_purchase_interests_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_push_preferences: {
        Row: {
          cpf: string;
          days_before: number;
          updated_at: string;
        };
        Insert: {
          cpf: string;
          days_before?: number;
          updated_at?: string;
        };
        Update: {
          cpf?: string;
          days_before?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      customer_ratings: {
        Row: {
          comment: string | null;
          cpf: string;
          created_at: string;
          id: string;
          sale_id: string;
          service_stars: number;
          store_id: string;
          store_stars: number;
        };
        Insert: {
          comment?: string | null;
          cpf: string;
          created_at?: string;
          id?: string;
          sale_id: string;
          service_stars: number;
          store_id: string;
          store_stars: number;
        };
        Update: {
          comment?: string | null;
          cpf?: string;
          created_at?: string;
          id?: string;
          sale_id?: string;
          service_stars?: number;
          store_id?: string;
          store_stars?: number;
        };
        Relationships: [
          {
            foreignKeyName: "customer_ratings_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_ratings_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_references: {
        Row: {
          created_at: string;
          created_by: string;
          customer_id: string;
          id: string;
          name: string;
          phone: string;
          relation: string;
          store_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          customer_id: string;
          id?: string;
          name: string;
          phone: string;
          relation: string;
          store_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          customer_id?: string;
          id?: string;
          name?: string;
          phone?: string;
          relation?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_references_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_references_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_referral_codes: {
        Row: {
          code: string;
          cpf: string;
          created_at: string;
        };
        Insert: {
          code: string;
          cpf: string;
          created_at?: string;
        };
        Update: {
          code?: string;
          cpf?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      customer_renegotiation_requests: {
        Row: {
          created_at: string;
          entry_cents: number;
          installment_cents: number[];
          request_id: string;
          sale_id: string;
          total_cents: number;
        };
        Insert: {
          created_at?: string;
          entry_cents: number;
          installment_cents: number[];
          request_id: string;
          sale_id: string;
          total_cents: number;
        };
        Update: {
          created_at?: string;
          entry_cents?: number;
          installment_cents?: number[];
          request_id?: string;
          sale_id?: string;
          total_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "customer_renegotiation_requests_request_id_fkey";
            columns: ["request_id"];
            referencedRelation: "customer_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_renegotiation_requests_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_request_attachments: {
        Row: {
          cpf: string;
          created_at: string;
          file_size_bytes: number;
          id: string;
          mime_type: string;
          object_path: string;
          request_id: string;
          storage_removed_at: string | null;
          superseded_by: string | null;
        };
        Insert: {
          cpf: string;
          created_at?: string;
          file_size_bytes: number;
          id?: string;
          mime_type: string;
          object_path: string;
          request_id: string;
          storage_removed_at?: string | null;
          superseded_by?: string | null;
        };
        Update: {
          cpf?: string;
          created_at?: string;
          file_size_bytes?: number;
          id?: string;
          mime_type?: string;
          object_path?: string;
          request_id?: string;
          storage_removed_at?: string | null;
          superseded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_request_attachments_request_id_fkey";
            columns: ["request_id"];
            referencedRelation: "customer_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_request_attachments_superseded_by_fkey";
            columns: ["superseded_by"];
            referencedRelation: "customer_request_attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_request_events: {
        Row: {
          actor_id: string | null;
          actor_kind: string;
          body: string | null;
          created_at: string;
          event_type: string;
          id: string;
          request_id: string;
        };
        Insert: {
          actor_id?: string | null;
          actor_kind: string;
          body?: string | null;
          created_at?: string;
          event_type: string;
          id?: string;
          request_id: string;
        };
        Update: {
          actor_id?: string | null;
          actor_kind?: string;
          body?: string | null;
          created_at?: string;
          event_type?: string;
          id?: string;
          request_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_request_events_request_id_fkey";
            columns: ["request_id"];
            referencedRelation: "customer_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_requests: {
        Row: {
          cpf: string;
          created_at: string;
          customer_name: string;
          feedback: number | null;
          id: string;
          kind: string;
          message: string;
          responded_at: string | null;
          responded_by: string | null;
          response: string | null;
          retention_last_activity_at: string;
          sale_id: string | null;
          status: string;
          store_id: string | null;
        };
        Insert: {
          cpf: string;
          created_at?: string;
          customer_name: string;
          feedback?: number | null;
          id?: string;
          kind: string;
          message: string;
          responded_at?: string | null;
          responded_by?: string | null;
          response?: string | null;
          retention_last_activity_at?: string;
          sale_id?: string | null;
          status?: string;
          store_id?: string | null;
        };
        Update: {
          cpf?: string;
          created_at?: string;
          customer_name?: string;
          feedback?: number | null;
          id?: string;
          kind?: string;
          message?: string;
          responded_at?: string | null;
          responded_by?: string | null;
          response?: string | null;
          retention_last_activity_at?: string;
          sale_id?: string | null;
          status?: string;
          store_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_requests_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_requests_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_sessions: {
        Row: {
          cpf: string;
          created_at: string;
          expires_at: string;
          id: string;
          last_seen_at: string;
          remembered: boolean;
          revoked_at: string | null;
          token_hash: string;
          user_agent: string | null;
        };
        Insert: {
          cpf: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          last_seen_at?: string;
          remembered?: boolean;
          revoked_at?: string | null;
          token_hash: string;
          user_agent?: string | null;
        };
        Update: {
          cpf?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          last_seen_at?: string;
          remembered?: boolean;
          revoked_at?: string | null;
          token_hash?: string;
          user_agent?: string | null;
        };
        Relationships: [];
      };
      customer_verifications: {
        Row: {
          application_id: string;
          attempts: number;
          channel: string;
          code_hash: string;
          created_at: string;
          created_by: string | null;
          destination_hint: string;
          expires_at: string;
          id: string;
          store_id: string;
          verified_at: string | null;
        };
        Insert: {
          application_id: string;
          attempts?: number;
          channel: string;
          code_hash: string;
          created_at?: string;
          created_by?: string | null;
          destination_hint: string;
          expires_at?: string;
          id?: string;
          store_id: string;
          verified_at?: string | null;
        };
        Update: {
          application_id?: string;
          attempts?: number;
          channel?: string;
          code_hash?: string;
          created_at?: string;
          created_by?: string | null;
          destination_hint?: string;
          expires_at?: string;
          id?: string;
          store_id?: string;
          verified_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_verifications_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      customer_verified_contacts: {
        Row: {
          cpf: string;
          email: string | null;
          phone: string | null;
          updated_at: string;
        };
        Insert: {
          cpf: string;
          email?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          cpf?: string;
          email?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      customers: {
        Row: {
          address_complement: string | null;
          address_line: string | null;
          address_number: string | null;
          archived_at: string | null;
          birth_date: string | null;
          city: string | null;
          cpf: string;
          created_at: string;
          created_by: string;
          email: string | null;
          full_name: string;
          id: string;
          monthly_income_cents: number | null;
          neighborhood: string | null;
          occupation: string | null;
          phone: string;
          postal_code: string | null;
          state: string | null;
          store_id: string;
          updated_at: string;
        };
        Insert: {
          address_complement?: string | null;
          address_line?: string | null;
          address_number?: string | null;
          archived_at?: string | null;
          birth_date?: string | null;
          city?: string | null;
          cpf: string;
          created_at?: string;
          created_by: string;
          email?: string | null;
          full_name: string;
          id?: string;
          monthly_income_cents?: number | null;
          neighborhood?: string | null;
          occupation?: string | null;
          phone: string;
          postal_code?: string | null;
          state?: string | null;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          address_complement?: string | null;
          address_line?: string | null;
          address_number?: string | null;
          archived_at?: string | null;
          birth_date?: string | null;
          city?: string | null;
          cpf?: string;
          created_at?: string;
          created_by?: string;
          email?: string | null;
          full_name?: string;
          id?: string;
          monthly_income_cents?: number | null;
          neighborhood?: string | null;
          occupation?: string | null;
          phone?: string;
          postal_code?: string | null;
          state?: string | null;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customers_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      document_ai_prechecks: {
        Row: {
          application_id: string;
          created_at: string;
          document_id: string;
          findings: Json;
          finished_at: string | null;
          legible: boolean | null;
          matches_form: boolean | null;
          model: string | null;
          requested_by: string | null;
          status: string;
          store_id: string;
          summary: string | null;
        };
        Insert: {
          application_id: string;
          created_at?: string;
          document_id: string;
          findings?: Json;
          finished_at?: string | null;
          legible?: boolean | null;
          matches_form?: boolean | null;
          model?: string | null;
          requested_by?: string | null;
          status?: string;
          store_id: string;
          summary?: string | null;
        };
        Update: {
          application_id?: string;
          created_at?: string;
          document_id?: string;
          findings?: Json;
          finished_at?: string | null;
          legible?: boolean | null;
          matches_form?: boolean | null;
          model?: string | null;
          requested_by?: string | null;
          status?: string;
          store_id?: string;
          summary?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "document_ai_prechecks_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "document_ai_prechecks_document_id_fkey";
            columns: ["document_id"];
            referencedRelation: "application_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_ai_prechecks_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      document_retention_jobs: {
        Row: {
          application_id: string | null;
          approved_by: string;
          attempts: number;
          bucket: string;
          cpf: string;
          created_at: string;
          eligible_at: string;
          finished_at: string | null;
          id: string;
          kind: string;
          last_error: string | null;
          object_path: string;
          policy_version: number;
          reason: string;
          retry_at: string;
          status: string;
          store_id: string | null;
          target_id: string;
        };
        Insert: {
          application_id?: string | null;
          approved_by: string;
          attempts?: number;
          bucket: string;
          cpf: string;
          created_at?: string;
          eligible_at: string;
          finished_at?: string | null;
          id?: string;
          kind: string;
          last_error?: string | null;
          object_path: string;
          policy_version: number;
          reason: string;
          retry_at?: string;
          status?: string;
          store_id?: string | null;
          target_id: string;
        };
        Update: {
          application_id?: string | null;
          approved_by?: string;
          attempts?: number;
          bucket?: string;
          cpf?: string;
          created_at?: string;
          eligible_at?: string;
          finished_at?: string | null;
          id?: string;
          kind?: string;
          last_error?: string | null;
          object_path?: string;
          policy_version?: number;
          reason?: string;
          retry_at?: string;
          status?: string;
          store_id?: string | null;
          target_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_retention_jobs_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "document_retention_jobs_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      document_retention_policy: {
        Row: {
          attachment_days: number | null;
          automatic_enabled: boolean;
          document_days: number | null;
          expired_approval_days: number | null;
          rejected_days: number | null;
          singleton: boolean;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        Insert: {
          attachment_days?: number | null;
          automatic_enabled?: boolean;
          document_days?: number | null;
          expired_approval_days?: number | null;
          rejected_days?: number | null;
          singleton?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          attachment_days?: number | null;
          automatic_enabled?: boolean;
          document_days?: number | null;
          expired_approval_days?: number | null;
          rejected_days?: number | null;
          singleton?: boolean;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [];
      };
      document_reviews: {
        Row: {
          application_id: string;
          document_id: string;
          flagged_at: string;
          flagged_by: string | null;
          issue: string;
          store_id: string;
        };
        Insert: {
          application_id: string;
          document_id: string;
          flagged_at?: string;
          flagged_by?: string | null;
          issue: string;
          store_id: string;
        };
        Update: {
          application_id?: string;
          document_id?: string;
          flagged_at?: string;
          flagged_by?: string | null;
          issue?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "document_reviews_document_id_fkey";
            columns: ["document_id"];
            referencedRelation: "application_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      field_agents: {
        Row: {
          active: boolean;
          commission_rate_bps: number;
          coordinator_id: string | null;
          created_at: string;
          full_name: string;
          kind: string;
          override_rate_bps: number;
          phone: string | null;
          seller_rate_bps: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          active?: boolean;
          commission_rate_bps?: number;
          coordinator_id?: string | null;
          created_at?: string;
          full_name: string;
          kind: string;
          override_rate_bps?: number;
          phone?: string | null;
          seller_rate_bps?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          active?: boolean;
          commission_rate_bps?: number;
          coordinator_id?: string | null;
          created_at?: string;
          full_name?: string;
          kind?: string;
          override_rate_bps?: number;
          phone?: string | null;
          seller_rate_bps?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_agents_coordinator_id_fkey";
            columns: ["coordinator_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
        ];
      };
      field_commissions: {
        Row: {
          agent_id: string;
          amount_cents: number;
          base_cents: number;
          created_at: string;
          id: string;
          kind: string;
          paid_at: string | null;
          paid_by: string | null;
          paid_method: string | null;
          rate_bps: number;
          recovery_status: string | null;
          sale_id: string;
          status: string;
        };
        Insert: {
          agent_id: string;
          amount_cents: number;
          base_cents: number;
          created_at?: string;
          id?: string;
          kind: string;
          paid_at?: string | null;
          paid_by?: string | null;
          paid_method?: string | null;
          rate_bps: number;
          recovery_status?: string | null;
          sale_id: string;
          status?: string;
        };
        Update: {
          agent_id?: string;
          amount_cents?: number;
          base_cents?: number;
          created_at?: string;
          id?: string;
          kind?: string;
          paid_at?: string | null;
          paid_by?: string | null;
          paid_method?: string | null;
          rate_bps?: number;
          recovery_status?: string | null;
          sale_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_commissions_agent_id_fkey";
            columns: ["agent_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "field_commissions_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      feature_flag_stores: {
        Row: { flag_key: string; store_id: string };
        Insert: { flag_key: string; store_id: string };
        Update: { flag_key?: string; store_id?: string };
        Relationships: [
          {
            foreignKeyName: "feature_flag_stores_flag_key_fkey";
            columns: ["flag_key"];
            referencedRelation: "feature_flags";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "feature_flag_stores_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      feature_flags: {
        Row: { key: string; description: string; state: string; created_by: string | null; revision: number; updated_at: string };
        Insert: { key: string; description: string; state?: string; created_by?: string | null; revision?: number; updated_at?: string };
        Update: { key?: string; description?: string; state?: string; created_by?: string | null; revision?: number; updated_at?: string };
        Relationships: [];
      };
      field_contact_events: {
        Row: {
          actor_id: string;
          created_at: string;
          id: string;
          kind: string;
          opportunity_id: string;
          result: string;
        };
        Insert: {
          actor_id: string;
          created_at?: string;
          id?: string;
          kind: string;
          opportunity_id: string;
          result: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          opportunity_id?: string;
          result?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_contact_events_opportunity_id_fkey";
            columns: ["opportunity_id"];
            referencedRelation: "field_opportunities";
            referencedColumns: ["id"];
          },
        ];
      };
      field_monthly_goals: {
        Row: {
          conversions: number;
          month: string;
          opportunities: number;
          seller_id: string;
          team_id: string;
          updated_at: string;
          visits: number;
        };
        Insert: {
          conversions: number;
          month: string;
          opportunities: number;
          seller_id: string;
          team_id: string;
          updated_at?: string;
          visits: number;
        };
        Update: {
          conversions?: number;
          month?: string;
          opportunities?: number;
          seller_id?: string;
          team_id?: string;
          updated_at?: string;
          visits?: number;
        };
        Relationships: [
          {
            foreignKeyName: "field_monthly_goals_seller_id_fkey";
            columns: ["seller_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "field_monthly_goals_team_id_fkey";
            columns: ["team_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
        ];
      };
      field_opportunities: {
        Row: {
          application_id: string | null;
          created_at: string;
          full_name: string;
          id: string;
          interest: string;
          notes: string;
          owner_id: string;
          phone: string;
          pre_application_id: string | null;
          return_on: string | null;
          stage: string;
          store_slug: string;
          team_id: string;
          updated_at: string;
        };
        Insert: {
          application_id?: string | null;
          created_at?: string;
          full_name: string;
          id?: string;
          interest: string;
          notes?: string;
          owner_id: string;
          phone: string;
          pre_application_id?: string | null;
          return_on?: string | null;
          stage?: string;
          store_slug: string;
          team_id: string;
          updated_at?: string;
        };
        Update: {
          application_id?: string | null;
          created_at?: string;
          full_name?: string;
          id?: string;
          interest?: string;
          notes?: string;
          owner_id?: string;
          phone?: string;
          pre_application_id?: string | null;
          return_on?: string | null;
          stage?: string;
          store_slug?: string;
          team_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_opportunities_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "field_opportunities_owner_id_fkey";
            columns: ["owner_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "field_opportunities_pre_application_id_fkey";
            columns: ["pre_application_id"];
            referencedRelation: "pre_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "field_opportunities_team_id_fkey";
            columns: ["team_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
        ];
      };
      field_opportunity_applications: {
        Row: {
          application_id: string;
          created_at: string;
          opportunity_id: string;
        };
        Insert: {
          application_id: string;
          created_at?: string;
          opportunity_id: string;
        };
        Update: {
          application_id?: string;
          created_at?: string;
          opportunity_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_opportunity_applications_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "field_opportunity_applications_opportunity_id_fkey";
            columns: ["opportunity_id"];
            referencedRelation: "field_opportunities";
            referencedColumns: ["id"];
          },
        ];
      };
      holidays: {
        Row: {
          day: string;
          name: string;
        };
        Insert: {
          day: string;
          name: string;
        };
        Update: {
          day?: string;
          name?: string;
        };
        Relationships: [];
      };
      installment_bundles: {
        Row: {
          amount_cents: number;
          charge_expires_at: string;
          charge_id: string;
          created_at: string;
          id: string;
          installment_ids: string[];
          items: Json;
          paid_amount_cents: number | null;
          paid_at: string | null;
          pix_copy_paste: string;
          sale_id: string;
          status: string;
          store_id: string;
        };
        Insert: {
          amount_cents: number;
          charge_expires_at: string;
          charge_id: string;
          created_at?: string;
          id?: string;
          installment_ids: string[];
          items: Json;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          pix_copy_paste: string;
          sale_id: string;
          status?: string;
          store_id: string;
        };
        Update: {
          amount_cents?: number;
          charge_expires_at?: string;
          charge_id?: string;
          created_at?: string;
          id?: string;
          installment_ids?: string[];
          items?: Json;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          pix_copy_paste?: string;
          sale_id?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "installment_bundles_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "installment_bundles_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      import_column_models: {
        Row: {
          id: string;
          store_id: string;
          kind: string;
          name: string;
          columns: Json;
          created_by: string;
          updated_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          kind: string;
          name: string;
          columns: Json;
          created_by: string;
          updated_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["import_column_models"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "import_column_models_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      import_jobs: {
        Row: {
          id: string;
          store_id: string;
          kind: string;
          origin: string;
          mode: string;
          status: string;
          total_rows: number;
          created_rows: number;
          updated_rows: number;
          skipped_rows: number;
          rejected_rows: number;
          created_by: string;
          created_at: string;
          legal_basis_code: string | null;
          legal_basis_confirmed_at: string | null;
          nfe_margin_bps: number | null;
          nfe_stock_entries: number;
          nfe_classified_rows: number;
          parent_job_id: string | null;
          received_rows: number;
          prepared_at: string | null;
          queued_at: string | null;
          error_code: string | null;
        };
        Insert: {
          id?: string;
          store_id: string;
          kind: string;
          origin: string;
          mode?: string;
          status?: string;
          total_rows?: number;
          created_rows?: number;
          updated_rows?: number;
          skipped_rows?: number;
          rejected_rows?: number;
          created_by: string;
          created_at?: string;
          legal_basis_code?: string | null;
          legal_basis_confirmed_at?: string | null;
          nfe_margin_bps?: number | null;
          nfe_stock_entries?: number;
          nfe_classified_rows?: number;
          parent_job_id?: string | null;
          received_rows?: number;
          prepared_at?: string | null;
          queued_at?: string | null;
          error_code?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["import_jobs"]["Insert"]>;
        Relationships: [
          { foreignKeyName: "import_jobs_store_id_fkey"; columns: ["store_id"]; referencedRelation: "stores"; referencedColumns: ["id"] },
        ];
      };
      import_rows: {
        Row: {
          job_id: string;
          store_id: string;
          row_number: number;
          source_line: number | null;
          fields: Json;
          normalized_fields: Json | null;
          nfe_data: Json | null;
          proposed_action: string | null;
          status: string;
          error_codes: string[];
          created_at: string;
        };
        Insert: {
          job_id: string;
          store_id: string;
          row_number: number;
          source_line?: number | null;
          fields: Json;
          normalized_fields?: Json | null;
          nfe_data?: Json | null;
          proposed_action?: string | null;
          status?: string;
          error_codes?: string[];
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["import_rows"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "import_rows_job_id_store_id_fkey";
            columns: ["job_id", "store_id"];
            referencedRelation: "import_jobs";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      installments: {
        Row: {
          agreement_id: string | null;
          amount_cents: number;
          boleto_url: string | null;
          contract_amount_cents: number | null;
          created_at: string;
          digitable_line: string | null;
          due_on: string;
          id: string;
          installment_number: number;
          issued_at: string | null;
          late_charges_cents: number;
          paid_amount_cents: number | null;
          paid_at: string | null;
          paid_method: string | null;
          pix_copy_paste: string | null;
          pix_expires_at: string | null;
          provider_charge_id: string | null;
          sale_id: string;
          status: string;
          store_id: string;
          write_off_reason: string | null;
          written_off_at: string | null;
        };
        Insert: {
          agreement_id?: string | null;
          amount_cents: number;
          boleto_url?: string | null;
          contract_amount_cents?: number | null;
          created_at?: string;
          digitable_line?: string | null;
          due_on: string;
          id?: string;
          installment_number: number;
          issued_at?: string | null;
          late_charges_cents?: number;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          paid_method?: string | null;
          pix_copy_paste?: string | null;
          pix_expires_at?: string | null;
          provider_charge_id?: string | null;
          sale_id: string;
          status?: string;
          store_id: string;
          write_off_reason?: string | null;
          written_off_at?: string | null;
        };
        Update: {
          agreement_id?: string | null;
          amount_cents?: number;
          boleto_url?: string | null;
          contract_amount_cents?: number | null;
          created_at?: string;
          digitable_line?: string | null;
          due_on?: string;
          id?: string;
          installment_number?: number;
          issued_at?: string | null;
          late_charges_cents?: number;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          paid_method?: string | null;
          pix_copy_paste?: string | null;
          pix_expires_at?: string | null;
          provider_charge_id?: string | null;
          sale_id?: string;
          status?: string;
          store_id?: string;
          write_off_reason?: string | null;
          written_off_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "installments_agreement_fkey";
            columns: ["agreement_id"];
            referencedRelation: "agreements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "installments_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "installments_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      lgpd_requests: {
        Row: {
          alerted_on: string | null;
          channel: string | null;
          cpf: string;
          created_at: string;
          created_by: string | null;
          due_on: string;
          id: string;
          kind: string;
          note: string | null;
          resolution: string | null;
          resolved_at: string | null;
          source: string;
          status: string;
        };
        Insert: {
          alerted_on?: string | null;
          channel?: string | null;
          cpf: string;
          created_at?: string;
          created_by?: string | null;
          due_on?: string;
          id?: string;
          kind: string;
          note?: string | null;
          resolution?: string | null;
          resolved_at?: string | null;
          source?: string;
          status?: string;
        };
        Update: {
          alerted_on?: string | null;
          channel?: string | null;
          cpf?: string;
          created_at?: string;
          created_by?: string | null;
          due_on?: string;
          id?: string;
          kind?: string;
          note?: string | null;
          resolution?: string | null;
          resolved_at?: string | null;
          source?: string;
          status?: string;
        };
        Relationships: [];
      };
      marketing_material_cleanup: {
        Row: {
          claimed_at: string | null;
          created_at: string;
          eligible_after: string;
          material_id: string;
          object_path: string;
          upload_reservation: boolean;
        };
        Insert: {
          claimed_at?: string | null;
          created_at?: string;
          eligible_after?: string;
          material_id: string;
          object_path: string;
          upload_reservation?: boolean;
        };
        Update: {
          claimed_at?: string | null;
          created_at?: string;
          eligible_after?: string;
          material_id?: string;
          object_path?: string;
          upload_reservation?: boolean;
        };
        Relationships: [];
      };
      marketing_materials: {
        Row: {
          active: boolean;
          audience: string;
          caption: string | null;
          created_at: string;
          created_by: string;
          deletion_pending: boolean;
          description: string | null;
          ends_on: string | null;
          file_size_bytes: number;
          id: string;
          kind: string;
          mime_type: string;
          object_path: string;
          segment: string | null;
          starts_on: string | null;
          store_id: string | null;
          title: string;
        };
        Insert: {
          active?: boolean;
          audience?: string;
          caption?: string | null;
          created_at?: string;
          created_by: string;
          deletion_pending?: boolean;
          description?: string | null;
          ends_on?: string | null;
          file_size_bytes: number;
          id?: string;
          kind: string;
          mime_type: string;
          object_path: string;
          segment?: string | null;
          starts_on?: string | null;
          store_id?: string | null;
          title: string;
        };
        Update: {
          active?: boolean;
          audience?: string;
          caption?: string | null;
          created_at?: string;
          created_by?: string;
          deletion_pending?: boolean;
          description?: string | null;
          ends_on?: string | null;
          file_size_bytes?: number;
          id?: string;
          kind?: string;
          mime_type?: string;
          object_path?: string;
          segment?: string | null;
          starts_on?: string | null;
          store_id?: string | null;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "marketing_materials_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      message_templates: {
        Row: {
          body: string;
          key: string;
          subject: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          body: string;
          key: string;
          subject?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          body?: string;
          key?: string;
          subject?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      monthly_reports_sent: {
        Row: {
          month: string;
          scope: string;
          sent_at: string;
        };
        Insert: {
          month: string;
          scope: string;
          sent_at?: string;
        };
        Update: {
          month?: string;
          scope?: string;
          sent_at?: string;
        };
        Relationships: [];
      };
      notification_jobs: {
        Row: {
          agreement_installment_id: string | null;
          attempts: number;
          channel: string;
          created_at: string;
          id: string;
          installment_id: string | null;
          last_error_code: string | null;
          provider_message_id: string | null;
          reminder_kind: string;
          reminder_stage: number | null;
          scheduled_on: string;
          sent_at: string | null;
          status: string;
          store_id: string;
          updated_at: string;
        };
        Insert: {
          agreement_installment_id?: string | null;
          attempts?: number;
          channel: string;
          created_at?: string;
          id?: string;
          installment_id?: string | null;
          last_error_code?: string | null;
          provider_message_id?: string | null;
          reminder_kind?: string;
          reminder_stage?: number | null;
          scheduled_on: string;
          sent_at?: string | null;
          status?: string;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          agreement_installment_id?: string | null;
          attempts?: number;
          channel?: string;
          created_at?: string;
          id?: string;
          installment_id?: string | null;
          last_error_code?: string | null;
          provider_message_id?: string | null;
          reminder_kind?: string;
          reminder_stage?: number | null;
          scheduled_on?: string;
          sent_at?: string | null;
          status?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_jobs_agreement_installment_id_fkey";
            columns: ["agreement_installment_id"];
            referencedRelation: "agreement_installments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_jobs_installment_same_store";
            columns: ["installment_id", "store_id"];
            referencedRelation: "installments";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "notification_jobs_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      operational_deliveries: {
        Row: {
          accepted_at: string | null;
          attempts: number;
          channel_outcomes: Json;
          claim_token: string;
          created_at: string;
          cycle: number;
          delivery_key: string;
          error_code: string | null;
          id: string;
          kind: string;
          reference_id: string | null;
          report_month: string | null;
          retry_after: string;
          scope: string | null;
          status: string;
          store_id: string | null;
          updated_at: string;
        };
        Insert: {
          accepted_at?: string | null;
          attempts?: number;
          channel_outcomes?: Json;
          claim_token?: string;
          created_at?: string;
          cycle?: number;
          delivery_key: string;
          error_code?: string | null;
          id?: string;
          kind: string;
          reference_id?: string | null;
          report_month?: string | null;
          retry_after?: string;
          scope?: string | null;
          status?: string;
          store_id?: string | null;
          updated_at?: string;
        };
        Update: {
          accepted_at?: string | null;
          attempts?: number;
          channel_outcomes?: Json;
          claim_token?: string;
          created_at?: string;
          cycle?: number;
          delivery_key?: string;
          error_code?: string | null;
          id?: string;
          kind?: string;
          reference_id?: string | null;
          report_month?: string | null;
          retry_after?: string;
          scope?: string | null;
          status?: string;
          store_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "operational_deliveries_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      operator_customer_notes: {
        Row: {
          body: string;
          cpf: string;
          created_at: string;
          created_by: string;
          id: string;
        };
        Insert: {
          body: string;
          cpf: string;
          created_at?: string;
          created_by: string;
          id?: string;
        };
        Update: {
          body?: string;
          cpf?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
        };
        Relationships: [];
      };
      operator_customer_tags: {
        Row: {
          cpf: string;
          tags: string[];
          updated_at: string;
        };
        Insert: {
          cpf: string;
          tags?: string[];
          updated_at?: string;
        };
        Update: {
          cpf?: string;
          tags?: string[];
          updated_at?: string;
        };
        Relationships: [];
      };
      operator_expenses: {
        Row: {
          amount_cents: number;
          category: string;
          competence: string;
          created_at: string;
          created_by: string;
          description: string;
          id: string;
          status: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          amount_cents: number;
          category: string;
          competence: string;
          created_at?: string;
          created_by: string;
          description: string;
          id?: string;
          status: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          amount_cents?: number;
          category?: string;
          competence?: string;
          created_at?: string;
          created_by?: string;
          description?: string;
          id?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [];
      };
      operator_prospects: {
        Row: {
          contact: string;
          created_at: string;
          created_by: string;
          id: string;
          name: string;
          next_contact_on: string | null;
          notes: string;
          owner_id: string;
          stage: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          contact: string;
          created_at?: string;
          created_by: string;
          id?: string;
          name: string;
          next_contact_on?: string | null;
          notes?: string;
          owner_id: string;
          stage: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          contact?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          name?: string;
          next_contact_on?: string | null;
          notes?: string;
          owner_id?: string;
          stage?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "operator_prospects_owner_id_fkey";
            columns: ["owner_id"];
            referencedRelation: "user_memberships";
            referencedColumns: ["user_id"];
          },
        ];
      };
      operator_report_presets: {
        Row: {
          created_at: string;
          definition: Json;
          id: string;
          title: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          definition: Json;
          id?: string;
          title: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          definition?: Json;
          id?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      operator_saved_filters: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          page: string;
          query: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          page?: string;
          query: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          page?: string;
          query?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      operator_tasks: {
        Row: {
          aftersale_event_id: string | null;
          application_id: string | null;
          assignee_id: string | null;
          created_at: string;
          created_by: string;
          customer_request_id: string | null;
          done_at: string | null;
          due_at: string;
          id: string;
          notified_at: string | null;
          priority: string;
          sale_id: string | null;
          title: string;
          updated_at: string;
        };
        Insert: {
          aftersale_event_id?: string | null;
          application_id?: string | null;
          assignee_id?: string | null;
          created_at?: string;
          created_by: string;
          customer_request_id?: string | null;
          done_at?: string | null;
          due_at: string;
          id?: string;
          notified_at?: string | null;
          priority?: string;
          sale_id?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          aftersale_event_id?: string | null;
          application_id?: string | null;
          assignee_id?: string | null;
          created_at?: string;
          created_by?: string;
          customer_request_id?: string | null;
          done_at?: string | null;
          due_at?: string;
          id?: string;
          notified_at?: string | null;
          priority?: string;
          sale_id?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "operator_tasks_aftersale_event_id_fkey";
            columns: ["aftersale_event_id"];
            referencedRelation: "store_aftersale_events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "operator_tasks_application_id_fkey";
            columns: ["application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "operator_tasks_customer_request_id_fkey";
            columns: ["customer_request_id"];
            referencedRelation: "customer_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "operator_tasks_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      operator_whatsapp_alerts: {
        Row: {
          application_id: string;
          attempts: number;
          claimed_at: string | null;
          created_at: string;
          id: string;
          last_error_code: string | null;
          sent_at: string | null;
          status: string;
          store_id: string;
        };
        Insert: {
          application_id: string;
          attempts?: number;
          claimed_at?: string | null;
          created_at?: string;
          id?: string;
          last_error_code?: string | null;
          sent_at?: string | null;
          status?: string;
          store_id: string;
        };
        Update: {
          application_id?: string;
          attempts?: number;
          claimed_at?: string | null;
          created_at?: string;
          id?: string;
          last_error_code?: string | null;
          sent_at?: string | null;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "operator_alerts_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "operator_whatsapp_alerts_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      whatsapp_sender_instances: {
        Row: {
          created_at: string;
          created_by: string | null;
          instance_name: string;
          priority: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          instance_name: string;
          priority: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          instance_name?: string;
          priority?: number;
        };
        Relationships: [];
      };
      payment_links: {
        Row: {
          created_at: string;
          expires_at: string;
          id: string;
          last_viewed_at: string | null;
          purpose: string;
          sale_id: string;
          store_id: string;
          token_hash: string;
          view_count: number;
        };
        Insert: {
          created_at?: string;
          expires_at: string;
          id?: string;
          last_viewed_at?: string | null;
          purpose: string;
          sale_id: string;
          store_id: string;
          token_hash: string;
          view_count?: number;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          id?: string;
          last_viewed_at?: string | null;
          purpose?: string;
          sale_id?: string;
          store_id?: string;
          token_hash?: string;
          view_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "payment_links_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "payment_links_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_receipts: {
        Row: {
          agreement_installment_id: string | null;
          channel: string;
          created_at: string;
          id: string;
          installment_id: string | null;
          last_error_code: string | null;
          sent_at: string | null;
          status: string;
          store_id: string;
        };
        Insert: {
          agreement_installment_id?: string | null;
          channel: string;
          created_at?: string;
          id?: string;
          installment_id?: string | null;
          last_error_code?: string | null;
          sent_at?: string | null;
          status?: string;
          store_id: string;
        };
        Update: {
          agreement_installment_id?: string | null;
          channel?: string;
          created_at?: string;
          id?: string;
          installment_id?: string | null;
          last_error_code?: string | null;
          sent_at?: string | null;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_receipts_agreement_installment_id_fkey";
            columns: ["agreement_installment_id"];
            referencedRelation: "agreement_installments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_receipts_installment_id_fkey";
            columns: ["installment_id"];
            referencedRelation: "installments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_receipts_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      pending_payout_events: {
        Row: {
          error_code: string | null;
          received_at: string;
          success: boolean;
          transfer_id: string;
        };
        Insert: {
          error_code?: string | null;
          received_at?: string;
          success: boolean;
          transfer_id: string;
        };
        Update: {
          error_code?: string | null;
          received_at?: string;
          success?: boolean;
          transfer_id?: string;
        };
        Relationships: [];
      };
      pix_automatic_authorizations: {
        Row: {
          cancellation_reason: string | null;
          conciliation_identifier: string | null;
          copy_paste: string | null;
          created_at: string;
          customer_id: string;
          environment: string;
          expires_at: string | null;
          frequency: string;
          id: string;
          remote_id: string;
          sale_id: string;
          status: string;
          store_id: string;
          updated_at: string;
          value_cents: number;
        };
        Insert: {
          cancellation_reason?: string | null;
          conciliation_identifier?: string | null;
          copy_paste?: string | null;
          created_at?: string;
          customer_id: string;
          environment: string;
          expires_at?: string | null;
          frequency: string;
          id?: string;
          remote_id: string;
          sale_id: string;
          status?: string;
          store_id: string;
          updated_at?: string;
          value_cents: number;
        };
        Update: {
          cancellation_reason?: string | null;
          conciliation_identifier?: string | null;
          copy_paste?: string | null;
          created_at?: string;
          customer_id?: string;
          environment?: string;
          expires_at?: string | null;
          frequency?: string;
          id?: string;
          remote_id?: string;
          sale_id?: string;
          status?: string;
          store_id?: string;
          updated_at?: string;
          value_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "pix_automatic_authorizations_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pix_automatic_authorizations_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      platform_settings: {
        Row: {
          agreement_max_discount_bps: number;
          agreement_offer_discount_bps: number;
          agreement_offer_max_installments: number;
          agreement_offer_max_overdue_days: number;
          agreement_offer_min_part_cents: number;
          agreement_offers_enabled: boolean;
          approval_valid_days: number;
          auto_approve_enabled: boolean;
          auto_approve_max_cents: number;
          auto_approve_min_paid: number;
          beneficiary_address: string;
          beneficiary_cnpj: string;
          beneficiary_legal_name: string;
          bureau_default_items: string[];
          bureau_full_items: string[];
          bureau_markup_bps: number;
          bureau_quick_items: string[];
          bureau_reuse_days: number;
          bureau_store_enabled: boolean;
          commission_rate_bps: number;
          credit_second_review_threshold_cents: number;
          default_addon_rate_bps: number;
          default_fortnightly_rate_bps: number;
          default_weekly_rate_bps: number;
          field_commission_cancellation: string;
          field_commission_delay_days: number;
          field_commission_trigger: string;
          hours_days: number[];
          hours_end: number;
          hours_start: number;
          late_fee_bps: number;
          late_interest_monthly_bps: number;
          lgpd_retention_years: number;
          max_installments: number;
          max_installments_by_segment: Json;
          monthly_fee_cents: number;
          monthly_fee_due_day: number;
          notice_text: string;
          notice_until: string | null;
          operation_goal_cents: number | null;
          operator_alert_phones: string;
          overdue_reminder_days: number[];
          payout_batch_min_cents: number;
          payout_daily_batch: boolean;
          payout_auto_limit_cents: number | null;
          dual_approval_limit_cents: number | null;
          queue_pause_message: string | null;
          queue_paused_until: string | null;
          referral_benefit_text: string | null;
          referral_enabled: boolean;
          reminder_days_before: number;
          require_operator_mfa: boolean;
          response_target_minutes: number;
          setup_block_days: number;
          setup_fee_cents: number;
          singleton: boolean;
          support_email: string;
          support_phone: string;
          trial_days: number;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          agreement_max_discount_bps?: number;
          agreement_offer_discount_bps?: number;
          agreement_offer_max_installments?: number;
          agreement_offer_max_overdue_days?: number;
          agreement_offer_min_part_cents?: number;
          agreement_offers_enabled?: boolean;
          approval_valid_days?: number;
          auto_approve_enabled?: boolean;
          auto_approve_max_cents?: number;
          auto_approve_min_paid?: number;
          beneficiary_address?: string;
          beneficiary_cnpj?: string;
          beneficiary_legal_name?: string;
          bureau_default_items?: string[];
          bureau_full_items?: string[];
          bureau_markup_bps?: number;
          bureau_quick_items?: string[];
          bureau_reuse_days?: number;
          bureau_store_enabled?: boolean;
          commission_rate_bps?: number;
          credit_second_review_threshold_cents?: number;
          default_addon_rate_bps?: number;
          default_fortnightly_rate_bps?: number;
          default_weekly_rate_bps?: number;
          field_commission_cancellation?: string;
          field_commission_delay_days?: number;
          field_commission_trigger?: string;
          hours_days?: number[];
          hours_end?: number;
          hours_start?: number;
          late_fee_bps?: number;
          late_interest_monthly_bps?: number;
          lgpd_retention_years?: number;
          max_installments?: number;
          max_installments_by_segment?: Json;
          monthly_fee_cents?: number;
          monthly_fee_due_day?: number;
          notice_text?: string;
          notice_until?: string | null;
          operation_goal_cents?: number | null;
          operator_alert_phones?: string;
          overdue_reminder_days?: number[];
          payout_batch_min_cents?: number;
          payout_daily_batch?: boolean;
          dual_approval_limit_cents?: number | null;
          queue_pause_message?: string | null;
          queue_paused_until?: string | null;
          referral_benefit_text?: string | null;
          referral_enabled?: boolean;
          reminder_days_before?: number;
          require_operator_mfa?: boolean;
          response_target_minutes?: number;
          setup_block_days?: number;
          setup_fee_cents?: number;
          singleton?: boolean;
          support_email?: string;
          support_phone?: string;
          trial_days?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          agreement_max_discount_bps?: number;
          agreement_offer_discount_bps?: number;
          agreement_offer_max_installments?: number;
          agreement_offer_max_overdue_days?: number;
          agreement_offer_min_part_cents?: number;
          agreement_offers_enabled?: boolean;
          approval_valid_days?: number;
          auto_approve_enabled?: boolean;
          auto_approve_max_cents?: number;
          auto_approve_min_paid?: number;
          beneficiary_address?: string;
          beneficiary_cnpj?: string;
          beneficiary_legal_name?: string;
          bureau_default_items?: string[];
          bureau_full_items?: string[];
          bureau_markup_bps?: number;
          bureau_quick_items?: string[];
          bureau_reuse_days?: number;
          bureau_store_enabled?: boolean;
          commission_rate_bps?: number;
          credit_second_review_threshold_cents?: number;
          default_addon_rate_bps?: number;
          default_fortnightly_rate_bps?: number;
          default_weekly_rate_bps?: number;
          field_commission_cancellation?: string;
          field_commission_delay_days?: number;
          field_commission_trigger?: string;
          hours_days?: number[];
          hours_end?: number;
          hours_start?: number;
          late_fee_bps?: number;
          late_interest_monthly_bps?: number;
          lgpd_retention_years?: number;
          max_installments?: number;
          max_installments_by_segment?: Json;
          monthly_fee_cents?: number;
          monthly_fee_due_day?: number;
          notice_text?: string;
          notice_until?: string | null;
          operation_goal_cents?: number | null;
          operator_alert_phones?: string;
          overdue_reminder_days?: number[];
          payout_batch_min_cents?: number;
          payout_daily_batch?: boolean;
          dual_approval_limit_cents?: number | null;
          queue_pause_message?: string | null;
          queue_paused_until?: string | null;
          referral_benefit_text?: string | null;
          referral_enabled?: boolean;
          reminder_days_before?: number;
          require_operator_mfa?: boolean;
          response_target_minutes?: number;
          setup_block_days?: number;
          setup_fee_cents?: number;
          singleton?: boolean;
          support_email?: string;
          support_phone?: string;
          trial_days?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      pre_applications: {
        Row: {
          address_complement: string | null;
          address_line: string | null;
          address_number: string | null;
          amount_cents: number | null;
          birth_date: string | null;
          city: string | null;
          consent_at: string;
          cpf: string;
          created_at: string;
          email: string | null;
          field_agent_id: string | null;
          field_confirmation_claimed_at: string | null;
          full_name: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          monthly_income_cents: number | null;
          neighborhood: string | null;
          occupation: string | null;
          phone: string;
          postal_code: string | null;
          preferred_visit: string | null;
          product: string | null;
          source: string | null;
          state: string | null;
          status: string;
          store_id: string;
          upload_session_id: string | null;
        };
        Insert: {
          address_complement?: string | null;
          address_line?: string | null;
          address_number?: string | null;
          amount_cents?: number | null;
          birth_date?: string | null;
          city?: string | null;
          consent_at: string;
          cpf: string;
          created_at?: string;
          email?: string | null;
          field_agent_id?: string | null;
          field_confirmation_claimed_at?: string | null;
          full_name: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          monthly_income_cents?: number | null;
          neighborhood?: string | null;
          occupation?: string | null;
          phone: string;
          postal_code?: string | null;
          preferred_visit?: string | null;
          product?: string | null;
          source?: string | null;
          state?: string | null;
          status?: string;
          store_id: string;
          upload_session_id?: string | null;
        };
        Update: {
          address_complement?: string | null;
          address_line?: string | null;
          address_number?: string | null;
          amount_cents?: number | null;
          birth_date?: string | null;
          city?: string | null;
          consent_at?: string;
          cpf?: string;
          created_at?: string;
          email?: string | null;
          field_agent_id?: string | null;
          field_confirmation_claimed_at?: string | null;
          full_name?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          monthly_income_cents?: number | null;
          neighborhood?: string | null;
          occupation?: string | null;
          phone?: string;
          postal_code?: string | null;
          preferred_visit?: string | null;
          product?: string | null;
          source?: string | null;
          state?: string | null;
          status?: string;
          store_id?: string;
          upload_session_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pre_applications_field_agent_id_fkey";
            columns: ["field_agent_id"];
            referencedRelation: "field_agents";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "pre_applications_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pre_applications_upload_session_id_fkey";
            columns: ["upload_session_id"];
            referencedRelation: "upload_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      product_variants: {
        Row: {
          active: boolean;
          attributes: Json;
          created_at: string;
          id: string;
          network_source_variant_id: string | null;
          price_cents: number | null;
          product_id: string;
          sku: string | null;
          stock_qty: number;
          store_id: string;
        };
        Insert: {
          active?: boolean;
          attributes?: Json;
          created_at?: string;
          id?: string;
          network_source_variant_id?: string | null;
          price_cents?: number | null;
          product_id: string;
          sku?: string | null;
          stock_qty?: number;
          store_id: string;
        };
        Update: {
          active?: boolean;
          attributes?: Json;
          created_at?: string;
          id?: string;
          network_source_variant_id?: string | null;
          price_cents?: number | null;
          product_id?: string;
          sku?: string | null;
          stock_qty?: number;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_variants_network_source_variant_id_fkey";
            columns: ["network_source_variant_id"];
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_variants_product_fk";
            columns: ["product_id", "store_id"];
            referencedRelation: "store_products";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "product_variants_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_webhook_events: {
        Row: {
          amount_cents: number | null;
          asaas_refunded_cents: number | null;
          charge_id: string | null;
          event_id: string;
          id: string;
          outcome: string | null;
          processed_at: string | null;
          provider: string;
          provider_paid_at: string | null;
          received_at: string;
        };
        Insert: {
          amount_cents?: number | null;
          asaas_refunded_cents?: number | null;
          charge_id?: string | null;
          event_id: string;
          id?: string;
          outcome?: string | null;
          processed_at?: string | null;
          provider: string;
          provider_paid_at?: string | null;
          received_at?: string;
        };
        Update: {
          amount_cents?: number | null;
          asaas_refunded_cents?: number | null;
          charge_id?: string | null;
          event_id?: string;
          id?: string;
          outcome?: string | null;
          processed_at?: string | null;
          provider?: string;
          provider_paid_at?: string | null;
          received_at?: string;
        };
        Relationships: [];
      };
      push_due_reminders: {
        Row: {
          attempt_count: number;
          claimed_at: string | null;
          completed_at: string | null;
          created_at: string;
          installment_id: string;
          kind: string;
          last_error: string | null;
          next_attempt_at: string | null;
          status: string;
        };
        Insert: {
          attempt_count?: number;
          claimed_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          installment_id: string;
          kind: string;
          last_error?: string | null;
          next_attempt_at?: string | null;
          status?: string;
        };
        Update: {
          attempt_count?: number;
          claimed_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          installment_id?: string;
          kind?: string;
          last_error?: string | null;
          next_attempt_at?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_due_reminders_installment_id_fkey";
            columns: ["installment_id"];
            referencedRelation: "installments";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          area: string;
          auth: string;
          created_at: string;
          customer_cpf: string | null;
          endpoint: string;
          failures: number;
          id: string;
          last_success_at: string | null;
          p256dh: string;
          store_id: string | null;
          user_id: string | null;
        };
        Insert: {
          area: string;
          auth: string;
          created_at?: string;
          customer_cpf?: string | null;
          endpoint: string;
          failures?: number;
          id?: string;
          last_success_at?: string | null;
          p256dh: string;
          store_id?: string | null;
          user_id?: string | null;
        };
        Update: {
          area?: string;
          auth?: string;
          created_at?: string;
          customer_cpf?: string | null;
          endpoint?: string;
          failures?: number;
          id?: string;
          last_success_at?: string | null;
          p256dh?: string;
          store_id?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      reconciliation_link_requests: {
        Row: {
          actor_id: string;
          completed_at: string | null;
          created_at: string;
          event_id: string;
          evidence: string;
          expires_at: string;
          id: string;
          reason: string;
          target_id: string;
          target_kind: string;
          target_snapshot: Json;
        };
        Insert: {
          actor_id: string;
          completed_at?: string | null;
          created_at?: string;
          event_id: string;
          evidence: string;
          expires_at?: string;
          id?: string;
          reason: string;
          target_id: string;
          target_kind: string;
          target_snapshot: Json;
        };
        Update: {
          actor_id?: string;
          completed_at?: string | null;
          created_at?: string;
          event_id?: string;
          evidence?: string;
          expires_at?: string;
          id?: string;
          reason?: string;
          target_id?: string;
          target_kind?: string;
          target_snapshot?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "reconciliation_link_requests_event_id_fkey";
            columns: ["event_id"];
            referencedRelation: "provider_webhook_events";
            referencedColumns: ["id"];
          },
        ];
      };
      reconciliation_reviews: {
        Row: {
          created_at: string;
          evidence: string | null;
          id: string;
          kind: string;
          note: string;
          payment_outcome: string | null;
          ref: string;
          reopen_reason: string | null;
          reopened_at: string | null;
          reopened_by: string | null;
          resolution_type: string;
          reviewed_by: string;
        };
        Insert: {
          created_at?: string;
          evidence?: string | null;
          id?: string;
          kind: string;
          note: string;
          payment_outcome?: string | null;
          ref: string;
          reopen_reason?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          resolution_type?: string;
          reviewed_by: string;
        };
        Update: {
          created_at?: string;
          evidence?: string | null;
          id?: string;
          kind?: string;
          note?: string;
          payment_outcome?: string | null;
          ref?: string;
          reopen_reason?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          resolution_type?: string;
          reviewed_by?: string;
        };
        Relationships: [];
      };
      referrals: {
        Row: {
          cancelled_at: string | null;
          cancelled_by: string | null;
          code: string;
          created_at: string;
          id: string;
          note: string | null;
          pre_application_id: string;
          qualified_at: string | null;
          referred_cpf_hash: string;
          referrer_cpf: string;
          referrer_first_name: string;
          rewarded_at: string | null;
          rewarded_by: string | null;
          sale_id: string | null;
          status: string;
          store_id: string;
        };
        Insert: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          code: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          pre_application_id: string;
          qualified_at?: string | null;
          referred_cpf_hash: string;
          referrer_cpf: string;
          referrer_first_name: string;
          rewarded_at?: string | null;
          rewarded_by?: string | null;
          sale_id?: string | null;
          status?: string;
          store_id: string;
        };
        Update: {
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          code?: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          pre_application_id?: string;
          qualified_at?: string | null;
          referred_cpf_hash?: string;
          referrer_cpf?: string;
          referrer_first_name?: string;
          rewarded_at?: string | null;
          rewarded_by?: string | null;
          sale_id?: string | null;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "referrals_code_fkey";
            columns: ["code"];
            referencedRelation: "customer_referral_codes";
            referencedColumns: ["code"];
          },
          {
            foreignKeyName: "referrals_pre_application_id_fkey";
            columns: ["pre_application_id"];
            referencedRelation: "pre_applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "referrals_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "referrals_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      reply_templates: {
        Row: {
          body: string;
          created_at: string;
          created_by: string;
          id: string;
          title: string;
        };
        Insert: {
          body: string;
          created_at?: string;
          created_by: string;
          id?: string;
          title: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          title?: string;
        };
        Relationships: [];
      };
      sale_cancellation_requests: {
        Row: {
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          id: string;
          kind: string;
          reason: string;
          requested_by: string;
          sale_id: string;
          status: string;
          store_id: string;
        };
        Insert: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          kind: string;
          reason: string;
          requested_by: string;
          sale_id: string;
          status?: string;
          store_id: string;
        };
        Update: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          kind?: string;
          reason?: string;
          requested_by?: string;
          sale_id?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_cancellation_requests_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_cancellation_requests_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_contracts: {
        Row: {
          accepted_at: string | null;
          accepted_ip: string | null;
          accepted_name: string | null;
          accepted_sha256: string | null;
          accepted_pdf_sha256: string | null;
          accepted_pdf_path: string | null;
          accepted_channel: string | null;
          accepted_user_agent: string | null;
          body: string;
          body_sha256: string;
          created_at: string;
          id: string;
          identity_required: boolean;
          identity_verification_id: string | null;
          sale_id: string;
          status: string;
          store_id: string;
          template_version: number;
        };
        Insert: {
          accepted_at?: string | null;
          accepted_ip?: string | null;
          accepted_name?: string | null;
          accepted_sha256?: string | null;
          accepted_pdf_sha256?: string | null;
          accepted_pdf_path?: string | null;
          accepted_channel?: string | null;
          accepted_user_agent?: string | null;
          body: string;
          body_sha256: string;
          created_at?: string;
          id?: string;
          identity_required?: boolean;
          identity_verification_id?: string | null;
          sale_id: string;
          status?: string;
          store_id: string;
          template_version: number;
        };
        Update: {
          accepted_at?: string | null;
          accepted_ip?: string | null;
          accepted_name?: string | null;
          accepted_sha256?: string | null;
          accepted_pdf_sha256?: string | null;
          accepted_pdf_path?: string | null;
          accepted_channel?: string | null;
          accepted_user_agent?: string | null;
          body?: string;
          body_sha256?: string;
          created_at?: string;
          id?: string;
          identity_required?: boolean;
          identity_verification_id?: string | null;
          sale_id?: string;
          status?: string;
          store_id?: string;
          template_version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sale_contracts_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "sale_contracts_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_deliveries: {
        Row: {
          checklist: Json;
          delivered_on: string | null;
          notes: string | null;
          product_serial: string | null;
          sale_id: string;
          scheduled_on: string | null;
          store_id: string;
          updated_at: string;
          updated_by: string;
          warranty_months: number | null;
        };
        Insert: {
          checklist?: Json;
          delivered_on?: string | null;
          notes?: string | null;
          product_serial?: string | null;
          sale_id: string;
          scheduled_on?: string | null;
          store_id: string;
          updated_at?: string;
          updated_by: string;
          warranty_months?: number | null;
        };
        Update: {
          checklist?: Json;
          delivered_on?: string | null;
          notes?: string | null;
          product_serial?: string | null;
          sale_id?: string;
          scheduled_on?: string | null;
          store_id?: string;
          updated_at?: string;
          updated_by?: string;
          warranty_months?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "sale_deliveries_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_deliveries_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_payoffs: {
        Row: {
          amount_cents: number;
          charge_expires_at: string;
          charge_id: string;
          created_at: string;
          discount_cents: number;
          id: string;
          installment_ids: string[];
          items: Json;
          original_cents: number;
          paid_amount_cents: number | null;
          paid_at: string | null;
          pix_copy_paste: string;
          sale_id: string;
          status: string;
          store_id: string;
        };
        Insert: {
          amount_cents: number;
          charge_expires_at: string;
          charge_id: string;
          created_at?: string;
          discount_cents: number;
          id?: string;
          installment_ids: string[];
          items: Json;
          original_cents: number;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          pix_copy_paste: string;
          sale_id: string;
          status?: string;
          store_id: string;
        };
        Update: {
          amount_cents?: number;
          charge_expires_at?: string;
          charge_id?: string;
          created_at?: string;
          discount_cents?: number;
          id?: string;
          installment_ids?: string[];
          items?: Json;
          original_cents?: number;
          paid_amount_cents?: number | null;
          paid_at?: string | null;
          pix_copy_paste?: string;
          sale_id?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_payoffs_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "sale_payoffs_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_signatures: {
        Row: {
          created_at: string;
          created_by: string;
          object_path: string;
          sale_id: string;
          signer_name: string;
          store_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          object_path: string;
          sale_id: string;
          signer_name: string;
          store_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          object_path?: string;
          sale_id?: string;
          signer_name?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_signatures_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_signatures_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      sales: {
        Row: {
          addon_rate_bps: number;
          application_id: string;
          cash_price_cents: number | null;
          commission_cents: number;
          commission_rate_bps: number;
          created_at: string;
          created_by: string;
          entry_cents: number;
          entry_charge_expires_at: string | null;
          entry_charge_id: string | null;
          entry_charge_method: string | null;
          entry_paid_at: string | null;
          entry_paid_method: string | null;
          entry_pix_copy_paste: string | null;
          entry_status: string;
          id: string;
          installment_cents: number;
          installment_count: number;
          late_fee_bps: number | null;
          late_interest_monthly_bps: number | null;
          payment_frequency: string;
          payout_model: string;
          pricing_version: number;
          retention_closed_at: string | null;
          sale_amount_cents: number;
          status: string;
          store_id: string;
          total_installments_cents: number;
        };
        Insert: {
          addon_rate_bps?: number;
          application_id: string;
          cash_price_cents?: number | null;
          commission_cents?: number;
          commission_rate_bps?: number;
          created_at?: string;
          created_by: string;
          entry_cents: number;
          entry_charge_expires_at?: string | null;
          entry_charge_id?: string | null;
          entry_charge_method?: string | null;
          entry_paid_at?: string | null;
          entry_paid_method?: string | null;
          entry_pix_copy_paste?: string | null;
          entry_status?: string;
          id?: string;
          installment_cents: number;
          installment_count: number;
          late_fee_bps?: number | null;
          late_interest_monthly_bps?: number | null;
          payment_frequency?: string;
          payout_model?: string;
          pricing_version?: number;
          retention_closed_at?: string | null;
          sale_amount_cents: number;
          status?: string;
          store_id: string;
          total_installments_cents: number;
        };
        Update: {
          addon_rate_bps?: number;
          application_id?: string;
          cash_price_cents?: number | null;
          commission_cents?: number;
          commission_rate_bps?: number;
          created_at?: string;
          created_by?: string;
          entry_cents?: number;
          entry_charge_expires_at?: string | null;
          entry_charge_id?: string | null;
          entry_charge_method?: string | null;
          entry_paid_at?: string | null;
          entry_paid_method?: string | null;
          entry_pix_copy_paste?: string | null;
          entry_status?: string;
          id?: string;
          installment_cents?: number;
          installment_count?: number;
          late_fee_bps?: number | null;
          late_interest_monthly_bps?: number | null;
          payment_frequency?: string;
          payout_model?: string;
          pricing_version?: number;
          retention_closed_at?: string | null;
          sale_amount_cents?: number;
          status?: string;
          store_id?: string;
          total_installments_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sales_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "sales_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      security_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          details: Json;
          event_type: string;
          id: string;
          store_id: string | null;
          target_user_id: string | null;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          details?: Json;
          event_type: string;
          id?: string;
          store_id?: string | null;
          target_user_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          details?: Json;
          event_type?: string;
          id?: string;
          store_id?: string | null;
          target_user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "security_events_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_terms: {
        Row: {
          accepted_at: string;
          store_id: string;
          user_id: string;
          version: number;
        };
        Insert: {
          accepted_at?: string;
          store_id: string;
          user_id: string;
          version?: number;
        };
        Update: {
          accepted_at?: string;
          store_id?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "staff_terms_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_movements: {
        Row: {
          created_at: string;
          created_by: string | null;
          delta: number;
          id: string;
          note: string | null;
          product_id: string;
          reason: string;
          retail_sale_id: string | null;
          reversal_of: string | null;
          sale_id: string | null;
          store_id: string;
          variant_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          delta: number;
          id?: string;
          note?: string | null;
          product_id: string;
          reason: string;
          retail_sale_id?: string | null;
          reversal_of?: string | null;
          sale_id?: string | null;
          store_id: string;
          variant_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          delta?: number;
          id?: string;
          note?: string | null;
          product_id?: string;
          reason?: string;
          retail_sale_id?: string | null;
          reversal_of?: string | null;
          sale_id?: string | null;
          store_id?: string;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_retail_sale_id_fkey";
            columns: ["retail_sale_id"];
            isOneToOne: false;
            referencedRelation: "store_retail_sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_product_fk";
            columns: ["product_id", "store_id"];
            referencedRelation: "store_products";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "stock_movements_reversal_of_fkey";
            columns: ["reversal_of"];
            referencedRelation: "stock_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_variant_fk";
            columns: ["variant_id", "product_id"];
            referencedRelation: "product_variants";
            referencedColumns: ["id", "product_id"];
          },
        ];
      };
      store_aftersale_events: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          kind: string;
          notes: string;
          request_key: string;
          sale_id: string;
          scheduled_on: string | null;
          store_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          kind: string;
          notes: string;
          request_key: string;
          sale_id: string;
          scheduled_on?: string | null;
          store_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          kind?: string;
          notes?: string;
          request_key?: string;
          sale_id?: string;
          scheduled_on?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_aftersale_events_sale_id_store_id_fkey";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_aftersale_events_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_retail_sales: {
        Row: {
          created_at: string;
          customer_name: string | null;
          customer_phone: string | null;
          id: string;
          paid_at: string;
          payment_method: string;
          request_fingerprint: string;
          request_key: string;
          sold_by: string;
          store_id: string;
          total_cents: number;
        };
        Insert: {
          created_at?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          id?: string;
          paid_at?: string;
          payment_method: string;
          request_fingerprint: string;
          request_key: string;
          sold_by: string;
          store_id: string;
          total_cents?: number;
        };
        Update: {
          created_at?: string;
          customer_name?: string | null;
          customer_phone?: string | null;
          id?: string;
          paid_at?: string;
          payment_method?: string;
          request_fingerprint?: string;
          request_key?: string;
          sold_by?: string;
          store_id?: string;
          total_cents?: number;
        };
        Relationships: [
          {
            foreignKeyName: "store_retail_sales_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_retail_sale_items: {
        Row: {
          created_at: string;
          id: string;
          product_id: string;
          product_name: string;
          quantity: number;
          sale_id: string;
          store_id: string;
          total_cents: number;
          unit_price_cents: number;
          variant_attributes: Json;
          variant_id: string | null;
        };
        Insert: {
          created_at?: string;
          id?: string;
          product_id: string;
          product_name: string;
          quantity: number;
          sale_id: string;
          store_id: string;
          total_cents: number;
          unit_price_cents: number;
          variant_attributes?: Json;
          variant_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          product_id?: string;
          product_name?: string;
          quantity?: number;
          sale_id?: string;
          store_id?: string;
          total_cents?: number;
          unit_price_cents?: number;
          variant_attributes?: Json;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_retail_sale_items_product_fk";
            columns: ["product_id", "store_id"];
            isOneToOne: false;
            referencedRelation: "store_products";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_retail_sale_items_sale_fk";
            columns: ["sale_id", "store_id"];
            isOneToOne: false;
            referencedRelation: "store_retail_sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_retail_sale_items_variant_fk";
            columns: ["variant_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id", "product_id"];
          },
        ];
      };
      store_retail_aftersale_cases: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          kind: string;
          request_fingerprint: string;
          request_key: string;
          sale_id: string;
          sale_item_id: string;
          status: string;
          store_id: string;
          summary: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          kind: string;
          request_fingerprint: string;
          request_key: string;
          sale_id: string;
          sale_item_id: string;
          status?: string;
          store_id: string;
          summary: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          kind?: string;
          request_fingerprint?: string;
          request_key?: string;
          sale_id?: string;
          sale_item_id?: string;
          status?: string;
          store_id?: string;
          summary?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_retail_aftersale_sale_fk";
            columns: ["sale_id", "store_id"];
            isOneToOne: false;
            referencedRelation: "store_retail_sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_retail_aftersale_item_fk";
            columns: ["sale_item_id", "sale_id", "store_id"];
            isOneToOne: false;
            referencedRelation: "store_retail_sale_items";
            referencedColumns: ["id", "sale_id", "store_id"];
          },
        ];
      };
      store_retail_aftersale_events: {
        Row: {
          case_id: string;
          created_at: string;
          created_by: string;
          event_type: string;
          id: string;
          notes: string;
          request_fingerprint: string;
          request_key: string;
          status: string;
          store_id: string;
        };
        Insert: {
          case_id: string;
          created_at?: string;
          created_by: string;
          event_type: string;
          id?: string;
          notes: string;
          request_fingerprint: string;
          request_key: string;
          status: string;
          store_id: string;
        };
        Update: {
          case_id?: string;
          created_at?: string;
          created_by?: string;
          event_type?: string;
          id?: string;
          notes?: string;
          request_fingerprint?: string;
          request_key?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_retail_aftersale_events_case_fk";
            columns: ["case_id", "store_id"];
            isOneToOne: false;
            referencedRelation: "store_retail_aftersale_cases";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      store_agenda_contacts: {
        Row: {
          actor_id: string;
          created_at: string;
          id: string;
          next_on: string | null;
          previous_on: string | null;
          request_key: string;
          result: string;
          sale_id: string | null;
          source_id: string;
          source_kind: string;
          store_id: string;
        };
        Insert: {
          actor_id: string;
          created_at?: string;
          id?: string;
          next_on?: string | null;
          previous_on?: string | null;
          request_key: string;
          result: string;
          sale_id?: string | null;
          source_id: string;
          source_kind: string;
          store_id: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          id?: string;
          next_on?: string | null;
          previous_on?: string | null;
          request_key?: string;
          result?: string;
          sale_id?: string | null;
          source_id?: string;
          source_kind?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_agenda_contacts_sale_id_store_id_fkey";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_agenda_contacts_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_announcement_reads: {
        Row: {
          announcement_id: string;
          read_at: string;
          store_id: string;
          user_id: string;
        };
        Insert: {
          announcement_id: string;
          read_at?: string;
          store_id: string;
          user_id: string;
        };
        Update: {
          announcement_id?: string;
          read_at?: string;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_announcement_reads_announcement_id_fkey";
            columns: ["announcement_id"];
            referencedRelation: "store_announcements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_announcement_reads_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_announcements: {
        Row: {
          audience: string;
          body: string;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string;
          id: string;
          notified_at: string | null;
          segment: string | null;
          store_id: string | null;
          title: string;
          visible_from: string;
        };
        Insert: {
          audience: string;
          body: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by: string;
          id?: string;
          notified_at?: string | null;
          segment?: string | null;
          store_id?: string | null;
          title: string;
          visible_from?: string;
        };
        Update: {
          audience?: string;
          body?: string;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          notified_at?: string | null;
          segment?: string | null;
          store_id?: string | null;
          title?: string;
          visible_from?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_announcements_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_application_refresh: {
        Row: { id: string; store_id: string; staff_user_id: string | null; changed_at: string };
        Insert: { id?: string; store_id: string; staff_user_id?: string | null; changed_at?: string };
        Update: { id?: string; store_id?: string; staff_user_id?: string | null; changed_at?: string };
        Relationships: [
          {
            foreignKeyName: "store_application_refresh_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_board_posts: {
        Row: {
          body: string;
          created_at: string;
          created_by: string;
          id: string;
          pinned: boolean;
          store_id: string;
        };
        Insert: {
          body: string;
          created_at?: string;
          created_by: string;
          id?: string;
          pinned?: boolean;
          store_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          pinned?: boolean;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_board_posts_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_branch_access: {
        Row: {
          created_at: string;
          created_by: string | null;
          role: string;
          staff_profile: string | null;
          store_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          role: string;
          staff_profile?: string | null;
          store_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          role?: string;
          staff_profile?: string | null;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_branch_access_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_controls: {
        Row: {
          internal_notes: string;
          store_id: string;
          unblock_reason: string | null;
          unblocked_until: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          internal_notes?: string;
          store_id: string;
          unblock_reason?: string | null;
          unblocked_until?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          internal_notes?: string;
          store_id?: string;
          unblock_reason?: string | null;
          unblocked_until?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_controls_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_credit_balances: {
        Row: {
          balance_cents: number;
          low_balance_cents: number;
          store_id: string;
          updated_at: string;
        };
        Insert: {
          balance_cents?: number;
          low_balance_cents?: number;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          balance_cents?: number;
          low_balance_cents?: number;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_credit_balances_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_credit_ledger: {
        Row: {
          amount_cents: number;
          balance_after_cents: number;
          consultation_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          reason: string | null;
          store_id: string;
          topup_id: string | null;
        };
        Insert: {
          amount_cents: number;
          balance_after_cents: number;
          consultation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          reason?: string | null;
          store_id: string;
          topup_id?: string | null;
        };
        Update: {
          amount_cents?: number;
          balance_after_cents?: number;
          consultation_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          reason?: string | null;
          store_id?: string;
          topup_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_credit_ledger_consultation_id_fkey";
            columns: ["consultation_id"];
            referencedRelation: "bureau_consultations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_credit_ledger_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_credit_ledger_topup_id_fkey";
            columns: ["topup_id"];
            referencedRelation: "store_credit_topups";
            referencedColumns: ["id"];
          },
        ];
      };
      store_credit_topups: {
        Row: {
          amount_cents: number;
          charge_expires_at: string | null;
          charge_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          paid_at: string | null;
          pix_copy_paste: string | null;
          status: string;
          store_id: string;
        };
        Insert: {
          amount_cents: number;
          charge_expires_at?: string | null;
          charge_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          paid_at?: string | null;
          pix_copy_paste?: string | null;
          status?: string;
          store_id: string;
        };
        Update: {
          amount_cents?: number;
          charge_expires_at?: string | null;
          charge_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          paid_at?: string | null;
          pix_copy_paste?: string | null;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_credit_topups_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_customer_notes: {
        Row: {
          body: string;
          created_at: string;
          created_by: string;
          customer_id: string;
          done: boolean;
          done_changed_at: string | null;
          id: string;
          kind: string;
          remind_on: string | null;
          store_id: string;
        };
        Insert: {
          body: string;
          created_at?: string;
          created_by: string;
          customer_id: string;
          done?: boolean;
          id?: string;
          kind?: string;
          remind_on?: string | null;
          store_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string;
          customer_id?: string;
          done?: boolean;
          id?: string;
          kind?: string;
          remind_on?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_customer_notes_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_customer_notes_customer_same_store";
            columns: ["customer_id", "store_id"];
            referencedRelation: "customers";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_customer_notes_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_saved_filters: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          query: string;
          scope: string;
          store_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          query: string;
          scope: string;
          store_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          query?: string;
          scope?: string;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      store_customer_tags: {
        Row: {
          customer_id: string;
          favorite: boolean;
          store_id: string;
          tags: string[];
          updated_at: string;
        };
        Insert: {
          customer_id: string;
          favorite?: boolean;
          store_id: string;
          tags?: string[];
          updated_at?: string;
        };
        Update: {
          customer_id?: string;
          favorite?: boolean;
          store_id?: string;
          tags?: string[];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_customer_tags_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_customer_tags_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_fee_warnings: {
        Row: {
          block_on: string;
          created_at: string;
          days_before: number;
          fee_id: string;
          store_id: string;
        };
        Insert: {
          block_on: string;
          created_at?: string;
          days_before: number;
          fee_id: string;
          store_id: string;
        };
        Update: {
          block_on?: string;
          created_at?: string;
          days_before?: number;
          fee_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_fee_warnings_fee_id_fkey";
            columns: ["fee_id"];
            referencedRelation: "store_fees";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_fee_warnings_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_fees: {
        Row: {
          amount_cents: number;
          boleto_url: string | null;
          charge_expires_at: string | null;
          charge_id: string | null;
          charge_requested_at: string | null;
          created_at: string;
          digitable_line: string | null;
          due_on: string;
          id: string;
          kind: string;
          note: string | null;
          paid_at: string | null;
          paid_method: string | null;
          pix_copy_paste: string | null;
          reference_month: string;
          status: string;
          store_id: string;
        };
        Insert: {
          amount_cents: number;
          boleto_url?: string | null;
          charge_expires_at?: string | null;
          charge_id?: string | null;
          charge_requested_at?: string | null;
          created_at?: string;
          digitable_line?: string | null;
          due_on: string;
          id?: string;
          kind?: string;
          note?: string | null;
          paid_at?: string | null;
          paid_method?: string | null;
          pix_copy_paste?: string | null;
          reference_month: string;
          status?: string;
          store_id: string;
        };
        Update: {
          amount_cents?: number;
          boleto_url?: string | null;
          charge_expires_at?: string | null;
          charge_id?: string | null;
          charge_requested_at?: string | null;
          created_at?: string;
          digitable_line?: string | null;
          due_on?: string;
          id?: string;
          kind?: string;
          note?: string | null;
          paid_at?: string | null;
          paid_method?: string | null;
          pix_copy_paste?: string | null;
          reference_month?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_fees_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_goals: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          month: string;
          store_id: string;
          target_cents: number;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          month: string;
          store_id: string;
          target_cents: number;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          month?: string;
          store_id?: string;
          target_cents?: number;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_goals_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_nps: {
        Row: {
          comment: string | null;
          created_at: string;
          id: string;
          score: number;
          store_id: string;
          user_id: string;
        };
        Insert: {
          comment?: string | null;
          created_at?: string;
          id?: string;
          score: number;
          store_id: string;
          user_id: string;
        };
        Update: {
          comment?: string | null;
          created_at?: string;
          id?: string;
          score?: number;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_nps_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_onboarding: {
        Row: {
          items: Json;
          notes: string | null;
          store_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          items?: Json;
          notes?: string | null;
          store_id: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          items?: Json;
          notes?: string | null;
          store_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_onboarding_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_page_visits: {
        Row: {
          day: string;
          source: string;
          store_id: string;
          visits: number;
        };
        Insert: {
          day: string;
          source?: string;
          store_id: string;
          visits?: number;
        };
        Update: {
          day?: string;
          source?: string;
          store_id?: string;
          visits?: number;
        };
        Relationships: [
          {
            foreignKeyName: "store_page_visits_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_payout_batches: {
        Row: {
          amount_cents: number;
          attempts: number;
          batch_date: string;
          completed_at: string | null;
          created_at: string;
          id: string;
          key_generation: number;
          last_error_code: string | null;
          payout_count: number;
          processing_started_at: string | null;
          provider_transfer_id: string | null;
          status: string;
          store_id: string;
        };
        Insert: {
          amount_cents: number;
          attempts?: number;
          batch_date: string;
          completed_at?: string | null;
          created_at?: string;
          id?: string;
          key_generation?: number;
          last_error_code?: string | null;
          payout_count: number;
          processing_started_at?: string | null;
          provider_transfer_id?: string | null;
          status?: string;
          store_id: string;
        };
        Update: {
          amount_cents?: number;
          attempts?: number;
          batch_date?: string;
          completed_at?: string | null;
          created_at?: string;
          id?: string;
          key_generation?: number;
          last_error_code?: string | null;
          payout_count?: number;
          processing_started_at?: string | null;
          provider_transfer_id?: string | null;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_payout_batches_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_payout_notices: {
        Row: {
          amount_cents: number;
          batch_id: string | null;
          created_at: string;
          id: string;
          payout_count: number;
          payout_id: string | null;
          sent_at: string | null;
          store_id: string;
        };
        Insert: {
          amount_cents: number;
          batch_id?: string | null;
          created_at?: string;
          id?: string;
          payout_count?: number;
          payout_id?: string | null;
          sent_at?: string | null;
          store_id: string;
        };
        Update: {
          amount_cents?: number;
          batch_id?: string | null;
          created_at?: string;
          id?: string;
          payout_count?: number;
          payout_id?: string | null;
          sent_at?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_payout_notices_batch_id_fkey";
            columns: ["batch_id"];
            referencedRelation: "store_payout_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_payout_notices_payout_id_fkey";
            columns: ["payout_id"];
            referencedRelation: "store_payouts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_payout_notices_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_payouts: {
        Row: {
          agreement_installment_id: string | null;
          amount_cents: number;
          approved_at: string | null;
          eligible_at: string | null;
          approved_by: string | null;
          attempts: number;
          batch_id: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          commission_cents: number;
          completed_at: string | null;
          created_at: string;
          gross_cents: number;
          id: string;
          installment_id: string | null;
          key_generation: number;
          last_error_code: string | null;
          processing_started_at: string | null;
          provider_transfer_id: string | null;
          sale_id: string;
          source: string;
          status: string;
          store_id: string;
        };
        Insert: {
          agreement_installment_id?: string | null;
          amount_cents: number;
          approved_at?: string | null;
          approved_by?: string | null;
          attempts?: number;
          batch_id?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          commission_cents?: number;
          completed_at?: string | null;
          created_at?: string;
          gross_cents: number;
          id?: string;
          installment_id?: string | null;
          key_generation?: number;
          last_error_code?: string | null;
          processing_started_at?: string | null;
          provider_transfer_id?: string | null;
          sale_id: string;
          source: string;
          status?: string;
          store_id: string;
        };
        Update: {
          agreement_installment_id?: string | null;
          amount_cents?: number;
          approved_at?: string | null;
          approved_by?: string | null;
          attempts?: number;
          batch_id?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          commission_cents?: number;
          completed_at?: string | null;
          created_at?: string;
          gross_cents?: number;
          id?: string;
          installment_id?: string | null;
          key_generation?: number;
          last_error_code?: string | null;
          processing_started_at?: string | null;
          provider_transfer_id?: string | null;
          sale_id?: string;
          source?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_payouts_agreement_installment_id_fkey";
            columns: ["agreement_installment_id"];
            referencedRelation: "agreement_installments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_payouts_batch_id_fkey";
            columns: ["batch_id"];
            referencedRelation: "store_payout_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_payouts_installment_id_fkey";
            columns: ["installment_id"];
            referencedRelation: "installments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_payouts_sale_same_store";
            columns: ["sale_id", "store_id"];
            referencedRelation: "sales";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_payouts_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_phone_units: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          imei_primary: string;
          imei_secondary: string | null;
          product_id: string;
          reserved_application_id: string | null;
          sale_id: string | null;
          store_id: string;
          variant_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          imei_primary: string;
          imei_secondary?: string | null;
          product_id: string;
          reserved_application_id?: string | null;
          sale_id?: string | null;
          store_id: string;
          variant_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          imei_primary?: string;
          imei_secondary?: string | null;
          product_id?: string;
          reserved_application_id?: string | null;
          sale_id?: string | null;
          store_id?: string;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_phone_units_product_fk";
            columns: ["product_id", "store_id"];
            referencedRelation: "store_products";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_phone_units_reserved_application_id_fkey";
            columns: ["reserved_application_id"];
            referencedRelation: "applications";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_phone_units_sale_id_fkey";
            columns: ["sale_id"];
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_phone_units_variant_fk";
            columns: ["variant_id", "product_id"];
            referencedRelation: "product_variants";
            referencedColumns: ["id", "product_id"];
          },
          {
            foreignKeyName: "store_phone_units_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_products: {
        Row: {
          active: boolean;
          attributes: Json;
          barcode: string | null;
          brand: string | null;
          category: string | null;
          cost_cents: number | null;
          created_at: string;
          created_by: string | null;
          description: string | null;
          entry_cents: number;
          id: string;
          imei_tracked: boolean;
          installment_count: number;
          kind: string;
          min_stock: number;
          name: string;
          ncm: string | null;
          network_price_editable: boolean;
          network_source_product_id: string | null;
          niche: string | null;
          payment_frequency: string;
          photo_paths: string[];
          price_cents: number;
          sku: string | null;
          stock_qty: number;
          store_id: string;
          track_stock: boolean;
          unit: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          attributes?: Json;
          barcode?: string | null;
          brand?: string | null;
          category?: string | null;
          cost_cents?: number | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          entry_cents?: number;
          id?: string;
          imei_tracked?: boolean;
          installment_count?: number;
          kind?: string;
          min_stock?: number;
          name: string;
          ncm?: string | null;
          network_price_editable?: boolean;
          network_source_product_id?: string | null;
          niche?: string | null;
          payment_frequency?: string;
          photo_paths?: string[];
          price_cents: number;
          sku?: string | null;
          stock_qty?: number;
          store_id: string;
          track_stock?: boolean;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          attributes?: Json;
          barcode?: string | null;
          brand?: string | null;
          category?: string | null;
          cost_cents?: number | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          entry_cents?: number;
          id?: string;
          imei_tracked?: boolean;
          installment_count?: number;
          kind?: string;
          min_stock?: number;
          name?: string;
          ncm?: string | null;
          network_price_editable?: boolean;
          network_source_product_id?: string | null;
          niche?: string | null;
          payment_frequency?: string;
          photo_paths?: string[];
          price_cents?: number;
          sku?: string | null;
          stock_qty?: number;
          store_id?: string;
          track_stock?: boolean;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_products_network_source_product_id_fkey";
            columns: ["network_source_product_id"];
            referencedRelation: "store_products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_products_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_quotations: {
        Row: {
          amount_cents: number;
          application_id: string | null;
          created_at: string;
          created_by: string;
          customer_id: string;
          description: string;
          entry_cents: number;
          id: string;
          installment_count: number;
          interest_id: string | null;
          next_contact_on: string | null;
          payment_frequency: string;
          request_key: string;
          stage: string;
          store_id: string;
          updated_at: string;
          valid_until: string;
        };
        Insert: {
          amount_cents: number;
          application_id?: string | null;
          created_at?: string;
          created_by: string;
          customer_id: string;
          description: string;
          entry_cents: number;
          id?: string;
          installment_count: number;
          interest_id?: string | null;
          next_contact_on?: string | null;
          payment_frequency: string;
          request_key: string;
          stage?: string;
          store_id: string;
          updated_at?: string;
          valid_until: string;
        };
        Update: {
          amount_cents?: number;
          application_id?: string | null;
          created_at?: string;
          created_by?: string;
          customer_id?: string;
          description?: string;
          entry_cents?: number;
          id?: string;
          installment_count?: number;
          interest_id?: string | null;
          next_contact_on?: string | null;
          payment_frequency?: string;
          request_key?: string;
          stage?: string;
          store_id?: string;
          updated_at?: string;
          valid_until?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_quotations_application_id_store_id_fkey";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_quotations_customer_id_store_id_fkey";
            columns: ["customer_id", "store_id"];
            referencedRelation: "customers";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_quotations_interest_id_store_id_fkey";
            columns: ["interest_id", "store_id"];
            referencedRelation: "customer_purchase_interests";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "store_quotations_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_signup_document_uploads: {
        Row: {
          cleanup_attempts: number;
          cleanup_claimed_at: string | null;
          created_at: string;
          id: string;
          ip_hash: string | null;
          object_path: string | null;
        };
        Insert: {
          cleanup_attempts?: number;
          cleanup_claimed_at?: string | null;
          created_at?: string;
          id?: string;
          ip_hash?: string | null;
          object_path?: string | null;
        };
        Update: {
          cleanup_attempts?: number;
          cleanup_claimed_at?: string | null;
          created_at?: string;
          id?: string;
          ip_hash?: string | null;
          object_path?: string | null;
        };
        Relationships: [];
      };
      store_signup_invites: {
        Row: {
          created_at: string;
          created_by: string;
          expires_at: string;
          id: string;
          label: string | null;
          target_email: string | null;
          segment: string | null;
          segment_other: string | null;
          parent_store_id: string | null;
          commission_rate_bps: number | null;
          monthly_fee_cents: number | null;
          setup_fee_cents: number | null;
          parent_request_id: string | null;
          revoked_at: string | null;
          token_hash: string;
          used_at: string | null;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          expires_at: string;
          id?: string;
          label?: string | null;
          target_email?: string | null;
          segment?: string | null;
          segment_other?: string | null;
          parent_store_id?: string | null;
          commission_rate_bps?: number | null;
          monthly_fee_cents?: number | null;
          setup_fee_cents?: number | null;
          parent_request_id?: string | null;
          revoked_at?: string | null;
          token_hash: string;
          used_at?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          expires_at?: string;
          id?: string;
          label?: string | null;
          target_email?: string | null;
          segment?: string | null;
          segment_other?: string | null;
          parent_store_id?: string | null;
          commission_rate_bps?: number | null;
          monthly_fee_cents?: number | null;
          setup_fee_cents?: number | null;
          parent_request_id?: string | null;
          revoked_at?: string | null;
          token_hash?: string;
          used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_signup_invites_parent_request_id_fkey";
            columns: ["parent_request_id"];
            referencedRelation: "store_signup_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_signup_invites_parent_store_id_fkey";
            columns: ["parent_store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_terms_acceptances: {
        Row: {
          id: string;
          store_id: string;
          document_id: string;
          document_version: string;
          document_sha256: string;
          rendered_body: string;
          rendered_sha256: string;
          commercial_annex: string;
          commercial_annex_sha256: string;
          accepted_by: string;
          representative_name: string;
          representative_cpf_masked: string;
          representative_role: string;
          authority_declaration: string;
          ip: string;
          user_agent: string;
          aal: string;
          accepted_at: string;
          pdf_id: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      store_terms_pilot: {
        Row: { store_id: string; enabled: boolean };
        Insert: { store_id: string; enabled?: boolean };
        Update: { store_id?: string; enabled?: boolean };
        Relationships: [
          {
            foreignKeyName: "store_terms_pilot_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: true;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_terms_publications: {
        Row: {
          id: string;
          version: string;
          effective_on: string;
          documents: Json;
          proposed_by: string;
          proposed_at: string;
          published_by: string | null;
          published_at: string | null;
          withdrawn_at: string | null;
        };
        Insert: {
          id?: string;
          version: string;
          effective_on: string;
          documents: Json;
          proposed_by: string;
          proposed_at?: string;
          published_by?: string | null;
          published_at?: string | null;
          withdrawn_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["store_terms_publications"]["Insert"]>;
        Relationships: [];
      };
      store_terms_representation: {
        Row: {
          id: string;
          store_id: string;
          representative_id: string;
          kind: string;
          object_path: string;
          status: string;
          created_at: string;
          reviewed_by: string | null;
          reviewed_at: string | null;
          review_note: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      store_signup_requests: {
        Row: {
          data: Json;
          id: string;
          invite_id: string | null;
          ip_hash: string | null;
          matrix_parent_store_id: string | null;
          origin: string;
          owner_user_id: string | null;
          parent_request_id: string | null;
          reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          status_token_hash: string | null;
          store_id: string | null;
          submitted_at: string;
        };
        Insert: {
          data: Json;
          id?: string;
          invite_id?: string | null;
          ip_hash?: string | null;
          matrix_parent_store_id?: string | null;
          origin?: string;
          owner_user_id?: string | null;
          parent_request_id?: string | null;
          reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          status_token_hash?: string | null;
          store_id?: string | null;
          submitted_at?: string;
        };
        Update: {
          data?: Json;
          id?: string;
          invite_id?: string | null;
          ip_hash?: string | null;
          matrix_parent_store_id?: string | null;
          origin?: string;
          owner_user_id?: string | null;
          parent_request_id?: string | null;
          reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          status_token_hash?: string | null;
          store_id?: string | null;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_signup_requests_invite_id_fkey";
            columns: ["invite_id"];
            referencedRelation: "store_signup_invites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_signup_requests_matrix_parent_store_id_fkey";
            columns: ["matrix_parent_store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_signup_requests_parent_request_id_fkey";
            columns: ["parent_request_id"];
            referencedRelation: "store_signup_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "store_signup_requests_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_training: {
        Row: {
          completed_at: string;
          module: string;
          score: number | null;
          store_id: string;
          user_id: string;
        };
        Insert: {
          completed_at?: string;
          module: string;
          score?: number | null;
          store_id: string;
          user_id: string;
        };
        Update: {
          completed_at?: string;
          module?: string;
          score?: number | null;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_training_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      stores: {
        Row: {
          active: boolean;
          address_complement: string | null;
          address_line: string | null;
          address_number: string | null;
          billing_start_on: string;
          city: string | null;
          cnpj: string | null;
          commission_rate_bps: number | null;
          created_at: string;
          credit_portfolio_limit_cents: number | null;
          email: string | null;
          id: string;
          legal_name: string | null;
          logo_path: string | null;
          monthly_fee_cents: number | null;
          monthly_fee_since: string | null;
          setup_fee_cents: number | null;
          monthly_revenue_cents: number | null;
          name: string;
          neighborhood: string | null;
          opening_date: string | null;
          owner_cpf: string | null;
          parent_store_id: string | null;
          payout_destination: string | null;
          payout_method: string | null;
          payout_pix_key_type: string | null;
          person_type: string;
          phone: string | null;
          postal_code: string | null;
          responsible_cpf: string | null;
          responsible_email: string | null;
          responsible_name: string | null;
          responsible_phone: string | null;
          segment: string | null;
          segment_other: string | null;
          slug: string;
          staff_sees_own_only: boolean;
          state: string | null;
          state_registration: string | null;
          website: string | null;
          whatsapp: string | null;
        };
        Insert: {
          active?: boolean;
          address_complement?: string | null;
          address_line?: string | null;
          address_number?: string | null;
          billing_start_on: string;
          city?: string | null;
          cnpj?: string | null;
          commission_rate_bps?: number | null;
          created_at?: string;
          credit_portfolio_limit_cents?: number | null;
          email?: string | null;
          id?: string;
          legal_name?: string | null;
          logo_path?: string | null;
          monthly_fee_cents?: number | null;
          monthly_fee_since?: string | null;
          setup_fee_cents?: number | null;
          monthly_revenue_cents?: number | null;
          name: string;
          neighborhood?: string | null;
          opening_date?: string | null;
          owner_cpf?: string | null;
          parent_store_id?: string | null;
          payout_destination?: string | null;
          payout_method?: string | null;
          payout_pix_key_type?: string | null;
          person_type?: string;
          phone?: string | null;
          postal_code?: string | null;
          responsible_cpf?: string | null;
          responsible_email?: string | null;
          responsible_name?: string | null;
          responsible_phone?: string | null;
          segment?: string | null;
          segment_other?: string | null;
          slug: string;
          staff_sees_own_only?: boolean;
          state?: string | null;
          state_registration?: string | null;
          website?: string | null;
          whatsapp?: string | null;
        };
        Update: {
          active?: boolean;
          address_complement?: string | null;
          address_line?: string | null;
          address_number?: string | null;
          billing_start_on?: string;
          city?: string | null;
          cnpj?: string | null;
          commission_rate_bps?: number | null;
          created_at?: string;
          credit_portfolio_limit_cents?: number | null;
          email?: string | null;
          id?: string;
          legal_name?: string | null;
          logo_path?: string | null;
          monthly_fee_cents?: number | null;
          monthly_fee_since?: string | null;
          setup_fee_cents?: number | null;
          monthly_revenue_cents?: number | null;
          name?: string;
          neighborhood?: string | null;
          opening_date?: string | null;
          owner_cpf?: string | null;
          parent_store_id?: string | null;
          payout_destination?: string | null;
          payout_method?: string | null;
          payout_pix_key_type?: string | null;
          person_type?: string;
          phone?: string | null;
          postal_code?: string | null;
          responsible_cpf?: string | null;
          responsible_email?: string | null;
          responsible_name?: string | null;
          responsible_phone?: string | null;
          segment?: string | null;
          segment_other?: string | null;
          slug?: string;
          staff_sees_own_only?: boolean;
          state?: string | null;
          state_registration?: string | null;
          website?: string | null;
          whatsapp?: string | null;
        };
        Relationships: [];
      };
      support_messages: {
        Row: {
          author_id: string | null;
          body: string;
          created_at: string;
          from_operator: boolean;
          id: string;
          store_id: string;
          ticket_id: string;
        };
        Insert: {
          author_id?: string | null;
          body: string;
          created_at?: string;
          from_operator: boolean;
          id?: string;
          store_id: string;
          ticket_id: string;
        };
        Update: {
          author_id?: string | null;
          body?: string;
          created_at?: string;
          from_operator?: boolean;
          id?: string;
          store_id?: string;
          ticket_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "support_messages_ticket_same_store";
            columns: ["ticket_id", "store_id"];
            referencedRelation: "support_tickets";
            referencedColumns: ["id", "store_id"];
          },
        ];
      };
      support_tickets: {
        Row: {
          application_id: string | null;
          closed_at: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          last_message_at: string;
          opened_by_operator: boolean;
          payout_dispute_expected_cents: number | null;
          response_waiting_since: string | null;
          status: string;
          store_id: string;
          subject: string;
        };
        Insert: {
          application_id?: string | null;
          closed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          last_message_at?: string;
          opened_by_operator?: boolean;
          payout_dispute_expected_cents?: number | null;
          response_waiting_since?: string | null;
          status?: string;
          store_id: string;
          subject: string;
        };
        Update: {
          application_id?: string | null;
          closed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          last_message_at?: string;
          opened_by_operator?: boolean;
          payout_dispute_expected_cents?: number | null;
          response_waiting_since?: string | null;
          status?: string;
          store_id?: string;
          subject?: string;
        };
        Relationships: [
          {
            foreignKeyName: "support_tickets_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "support_tickets_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_request_metrics: {
        Row: {
          failure_count: number;
          hour_start: string;
          max_ms: number;
          provider: string;
          request_count: number;
          total_ms: number;
        };
        Insert: {
          failure_count: number;
          hour_start: string;
          max_ms: number;
          provider: string;
          request_count: number;
          total_ms: number;
        };
        Update: {
          failure_count?: number;
          hour_start?: string;
          max_ms?: number;
          provider?: string;
          request_count?: number;
          total_ms?: number;
        };
        Relationships: [];
      };
      system_heartbeat_failures: {
        Row: {
          created_at: string;
          error: string | null;
          id: number;
          job: string;
        };
        Insert: {
          created_at?: string;
          error?: string | null;
          id?: never;
          job: string;
        };
        Update: {
          created_at?: string;
          error?: string | null;
          id?: never;
          job?: string;
        };
        Relationships: [];
      };
      system_heartbeats: {
        Row: {
          details: Json;
          job: string;
          last_error: string | null;
          last_ok_at: string | null;
          last_run_at: string;
        };
        Insert: {
          details?: Json;
          job: string;
          last_error?: string | null;
          last_ok_at?: string | null;
          last_run_at?: string;
        };
        Update: {
          details?: Json;
          job?: string;
          last_error?: string | null;
          last_ok_at?: string | null;
          last_run_at?: string;
        };
        Relationships: [];
      };
      upload_session_files: {
        Row: {
          created_at: string;
          file_size_bytes: number;
          id: string;
          mime_type: string;
          object_path: string;
          session_id: string;
          slot: string;
          store_id: string;
        };
        Insert: {
          created_at?: string;
          file_size_bytes: number;
          id?: string;
          mime_type: string;
          object_path: string;
          session_id: string;
          slot: string;
          store_id: string;
        };
        Update: {
          created_at?: string;
          file_size_bytes?: number;
          id?: string;
          mime_type?: string;
          object_path?: string;
          session_id?: string;
          slot?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "upload_session_files_session_id_fkey";
            columns: ["session_id"];
            referencedRelation: "upload_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      upload_sessions: {
        Row: {
          created_at: string;
          created_by: string | null;
          expires_at: string;
          id: string;
          store_id: string;
          token_hash: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          id?: string;
          store_id: string;
          token_hash: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          id?: string;
          store_id?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "upload_sessions_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      user_memberships: {
        Row: {
          active: boolean;
          created_at: string;
          display_name: string | null;
          operator_function: string | null;
          operator_role: string | null;
          role: string;
          staff_profile: string | null;
          store_id: string | null;
          user_id: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          display_name?: string | null;
          operator_function?: string | null;
          operator_role?: string | null;
          role: string;
          staff_profile?: string | null;
          store_id?: string | null;
          user_id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          display_name?: string | null;
          operator_function?: string | null;
          operator_role?: string | null;
          role?: string;
          staff_profile?: string | null;
          store_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_memberships_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      user_notifications: {
        Row: {
          application_id: string | null;
          archived_at: string | null;
          created_at: string;
          details: Json;
          event_type: string;
          href: string | null;
          id: string;
          read_at: string | null;
          store_id: string | null;
          user_id: string;
        };
        Insert: {
          application_id?: string | null;
          archived_at?: string | null;
          created_at?: string;
          details?: Json;
          event_type: string;
          href?: string | null;
          id?: string;
          read_at?: string | null;
          store_id?: string | null;
          user_id: string;
        };
        Update: {
          application_id?: string | null;
          archived_at?: string | null;
          created_at?: string;
          details?: Json;
          event_type?: string;
          href?: string | null;
          id?: string;
          read_at?: string | null;
          store_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_notifications_application_same_store";
            columns: ["application_id", "store_id"];
            referencedRelation: "applications";
            referencedColumns: ["id", "store_id"];
          },
          {
            foreignKeyName: "user_notifications_store_id_fkey";
            columns: ["store_id"];
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_company_contacts: {
        Row: {
          created_at: string;
          created_by: string;
          cnpj: string;
          email: string | null;
          id: string;
          name: string;
          preapproval_cents: number | null;
          preapproval_valid_until: string | null;
          phone: string | null;
          store_id: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          cnpj: string;
          email?: string | null;
          id?: string;
          name: string;
          preapproval_cents?: number | null;
          preapproval_valid_until?: string | null;
          phone?: string | null;
          store_id: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          cnpj?: string;
          email?: string | null;
          id?: string;
          name?: string;
          preapproval_cents?: number | null;
          preapproval_valid_until?: string | null;
          phone?: string | null;
          store_id?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_company_contacts_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_incomplete_customers: {
        Row: {
          created_at: string;
          created_by: string;
          email: string | null;
          id: string;
          name: string;
          phone: string | null;
          store_id: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          email?: string | null;
          id?: string;
          name: string;
          phone?: string | null;
          store_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          email?: string | null;
          id?: string;
          name?: string;
          phone?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_incomplete_customers_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      webauthn_challenges: {
        Row: {
          challenge: string;
          cpf: string | null;
          expires_at: string;
          purpose: string;
        };
        Insert: {
          challenge: string;
          cpf?: string | null;
          expires_at?: string;
          purpose: string;
        };
        Update: {
          challenge?: string;
          cpf?: string | null;
          expires_at?: string;
          purpose?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      preview_store_company_contact_import: {
        Args: { p_basis_confirmed: boolean; p_rows: Json };
        Returns: Json;
      };
      apply_store_company_contact_import: {
        Args: { p_basis_confirmed: boolean; p_rows: Json };
        Returns: Json;
      };
      audit_bureau_consultation_access_v2: {
        Args: { p_access_type: string; p_consultation_id: string };
        Returns: undefined;
      };
      get_bureau_consultation_result: {
        Args: { p_consultation_id: string };
        Returns: Json;
      };
      mark_bureau_submission_uncertain: {
        Args: { p_id: string; p_provider_id?: string | null; p_sandbox?: boolean };
        Returns: boolean;
      };
      resolve_bureau_submission_uncertain: {
        Args: { p_confirm?: boolean; p_id: string; p_provider_id?: string | null; p_resolution: string; p_sandbox?: boolean };
        Returns: undefined;
      };
      ai_review_queue: {
        Args: { p_limit?: number };
        Returns: { id: string; store_id: string }[];
      };
      claim_ai_review: {
        Args: { p_application_id: string; p_worker_id: string };
        Returns: boolean;
      };
      add_application_note: {
        Args: { p_application_id: string; p_body: string };
        Returns: string;
      };
      add_cpf_restriction: {
        Args: { p_cpf: string; p_reason: string };
        Returns: string;
      };
      adjust_stock: {
        Args: {
          p_delta: number;
          p_note: string;
          p_product_id: string;
          p_reason: string;
          p_variant_id: string;
        };
        Returns: number;
      };
      available_phone_units: {
        Args: { p_application_id?: string | null; p_product_ids: string[] };
        Returns: {
          id: string;
          imei_suffix: string;
          product_id: string;
          reserved_by_application: boolean;
          variant_id: string | null;
        }[];
      };
      adjust_store_credit: {
        Args: { p_amount_cents: number; p_reason: string; p_store_id: string };
        Returns: number;
      };
      ai_review_identity: { Args: { p_application_id: string }; Returns: Json };
      ai_review_input: { Args: { p_application_id: string }; Returns: Json };
      analysis_time_now: { Args: never; Returns: Json };
      analyst_stats: { Args: never; Returns: Json };
      anonymize_customer: {
        Args: { p_cpf: string; p_request_id: string };
        Returns: string;
      };
      answer_customer_request: {
        Args: { p_close: boolean; p_id: string; p_response: string };
        Returns: Json;
      };
      application_attention_signals: {
        Args: { p_application_id: string };
        Returns: Json;
      };
      application_document_access: {
        Args: { p_application_id: string };
        Returns: {
          accessed_at: string;
          actor: string;
          actor_kind: string;
          document_type: string;
        }[];
      };
      application_income_commitment: {
        Args: { p_application_id: string };
        Returns: Json;
      };
      approve_document_retention_batch: {
        Args: { p_keys: string[]; p_reason: string; p_version: number };
        Returns: number;
      };
      approve_store_advance: {
        Args: { p_payout_id: string };
        Returns: string;
      };
      approve_store_advance_batch: {
        Args: { p_items: Json };
        Returns: number;
      };
      review_store_advance_batch: {
        Args: { p_payout_ids: string[] };
        Returns: {
          payout_id: string;
          approval_id: string;
          store_id: string;
          store_name: string;
          amount_cents: number;
          payout_method: string;
          masked_destination: string;
        }[];
      };
      pending_advance_approvals: {
        Args: { p_payout_ids: string[] };
        Returns: { payout_id: string; requested_by: string }[];
      };
      request_store_pix_change: {
        Args: { p_key_type: string; p_key: string };
        Returns: string;
      };
      store_payout_receipt_ids: { Args: { p_ids: string[] }; Returns: { payout_id: string }[] };
      store_payout_receipt: { Args: { p_id: string }; Returns: Json };
      store_payout_statement: {
        Args: {
          p_page: number;
          p_query: string;
          p_statuses: string[] | null;
          p_source: string | null;
          p_from: string | null;
          p_to: string | null;
          p_basis: string;
          p_late: boolean;
        };
        Returns: Json;
      };
      store_payout_statement_export: {
        Args: {
          p_query: string;
          p_statuses: string[] | null;
          p_source: string | null;
          p_from: string | null;
          p_to: string | null;
          p_basis: string;
          p_late: boolean;
          p_at: string | null;
          p_before_at: string | null;
          p_before_id: string | null;
          p_manifest: boolean;
        };
        Returns: Json;
      };
      reconcile_stuck_asaas_payout_with_receipt: {
        Args: {
          p_payout_id: string;
          p_operation: string;
          p_creator: string;
          p_started_at: string;
          p_environment: string;
          p_remote_id: string;
          p_outcome: string;
          p_actor: string;
          p_note: string;
          p_pix_end_to_end_id: string;
        };
        Returns: string;
      };
      store_pix_change_status: { Args: Record<PropertyKey, never>; Returns: Json };
      contest_store_pix_change: { Args: { p_id: string }; Returns: boolean };
      store_pix_change_review: { Args: { p_id: string }; Returns: Json };
      approve_store_pix_change: { Args: { p_id: string }; Returns: string };
      activate_store_pix_change: { Args: { p_id: string }; Returns: string };
      pending_store_pix_changes: {
        Args: { p_page?: number };
        Returns: {
          id: string;
          store_id: string;
          store_name: string;
          requested_at: string;
          status: string;
          key_type: string;
          previous_mask: string | null;
          requested_mask: string;
          hold_until: string | null;
          requested_by_me: boolean;
          email_status: string | null;
          whatsapp_status: string | null;
        }[];
      };
      read_store_pix_change_verification: { Args: { p_id: string }; Returns: Json };
      confirm_store_pix_change_verification: { Args: { p_id: string; p_proof: string }; Returns: boolean };
      claim_store_pix_change_notice: { Args: { p_id: string; p_channel: string; p_claim: string }; Returns: Json };
      finish_store_pix_change_notice: {
        Args: { p_id: string; p_channel: string; p_claim: string; p_outcome: string };
        Returns: boolean;
      };
      set_dual_approval_limit: {
        Args: { p_limit_cents: number | null };
        Returns: undefined;
      };
      approve_store_signup: {
        Args: { p_request_id: string; p_slug: string };
        Returns: string;
      };
      assign_application: {
        Args: { p_application_id: string; p_user_id: string };
        Returns: undefined;
      };
      assign_operator: {
        Args: { p_operator_role: string; p_user_id: string };
        Returns: undefined;
      };
      assign_store_membership: {
        Args: { p_role: string; p_store_id: string; p_user_id: string };
        Returns: undefined;
      };
      assign_store_staff: { Args: { p_user_id: string }; Returns: undefined };
      attach_agreement_installment_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_id: string;
        };
        Returns: undefined;
      };
      attach_asaas_boleto: {
        Args: {
          p_amount: number;
          p_charge: string;
          p_copy: string;
          p_expiry: string;
          p_id: string;
          p_kind: string;
          p_line: string;
          p_url: string;
        };
        Returns: undefined;
      };
      attach_reserved_asaas_boleto: {
        Args: {
          p_amount: number;
          p_charge: string;
          p_copy: string;
          p_expiry: string;
          p_id: string;
          p_line: string;
          p_reservation_id: string;
          p_url: string;
        };
        Returns: undefined;
      };
      attach_reserved_installment_pix: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_installment_id: string;
          p_reservation_id: string;
        };
        Returns: Json;
      };
      attach_reserved_installment_bundle_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_numbers: number[];
          p_reservation_id: string;
          p_sale_id: string;
        };
        Returns: undefined;
      };
      attach_reserved_sale_payoff_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_reservation_id: string;
          p_sale_id: string;
        };
        Returns: undefined;
      };
      attach_customer_app_sale_payoff_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_reservation_id: string;
          p_sale_id: string;
          p_session_hash: string;
        };
        Returns: undefined;
      };
      attach_consultation_provider: {
        Args: { p_id: string; p_provider_id: string; p_sandbox: boolean };
        Returns: undefined;
      };
      attach_entry_charge:
        | {
            Args: {
              p_charge_id: string;
              p_copy_paste: string;
              p_expires_at: string;
              p_sale_id: string;
            };
            Returns: undefined;
          }
        | {
            Args: {
              p_charge_id: string;
              p_copy_paste: string;
              p_expires_at: string;
              p_method: string;
              p_sale_id: string;
            };
            Returns: undefined;
          };
      attach_reserved_entry_charge: {
        Args: {
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_method: string;
          p_reservation_id: string;
          p_sale_id: string;
        };
        Returns: undefined;
      };
      attach_pix_automatic_entry_authorization: {
        Args: {
          p_conciliation_identifier: string;
          p_copy_paste: string;
          p_customer_id: string;
          p_environment: string;
          p_expires_at: string;
          p_frequency: string;
          p_remote_id: string;
          p_reservation_id: string;
          p_sale_id: string;
          p_value_cents: number;
        };
        Returns: string;
      };
      attach_installment_bundle_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_numbers: number[];
          p_sale_id: string;
        };
        Returns: undefined;
      };
      attach_installment_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_installment_id: string;
        };
        Returns: undefined;
      };
      attach_pix_automatic_entry_payment: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_conciliation: string;
        };
        Returns: string;
      };
      attach_recovered_asaas_transfer: {
        Args: { p_operation: string; p_transfer: string };
        Returns: undefined;
      };
      attach_sale_payoff_charge: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_sale_id: string;
        };
        Returns: undefined;
      };
      attach_store_credit_topup_charge: {
        Args: {
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_topup_id: string;
        };
        Returns: undefined;
      };
      attach_store_fee_charge: {
        Args: {
          p_charge_id: string;
          p_copy_paste: string;
          p_expires_at: string;
          p_fee_id: string;
        };
        Returns: undefined;
      };
      attach_store_signup_status_token: {
        Args: { p_request_id: string; p_token_hash: string };
        Returns: undefined;
      };
      audit_document_access: {
        Args: { p_document_id: string };
        Returns: undefined;
      };
      audit_sale_contract_access: {
        Args: { p_sale_id: string };
        Returns: undefined;
      };
      audit_store_signup_document_access: {
        Args: { p_request_id: string };
        Returns: string;
      };
      authorize_customer_contact_recovery: {
        Args: {
          p_customer_id: string;
          p_evidence: string;
          p_method: string;
          p_reason: string;
        };
        Returns: string;
      };
      auto_approve_application: {
        Args: { p_application_id: string };
        Returns: string;
      };
      begin_marketing_material_deletion: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      begin_operational_delivery: {
        Args: { p_id: string; p_token: string };
        Returns: boolean;
      };
      billing_summary: {
        Args: { p_store_id?: string };
        Returns: {
          amount_cents: number;
          bucket: string;
          installment_count: number;
        }[];
      };
      authorize_manual_payment_writeoff:
        | { Args: { p_reservation_id: string; p_paid_on: string; p_received_cents: number | null }; Returns: undefined }
        | {
            Args: {
              p_reservation_id: string;
              p_paid_on: string;
              p_received_cents: number | null;
              p_note: string | null;
              p_request_id: string | null;
            };
            Returns: string;
          };
      branch_links_for_store: {
        Args: { p_store_id: string };
        Returns: {
          current_store: string;
          email: string;
          role: string;
          user_id: string;
        }[];
      };
      bureau_period_summary: {
        Args: { p_from: string; p_to: string };
        Returns: {
          charged_cents: number;
          operator_cost_cents: number;
          operator_count: number;
          store_cost_cents: number;
          store_count: number;
        }[];
      };
      agreement_cancellation_charge_ids: {
        Args: { p_agreement_id: string };
        Returns: string[];
      };
      reconcile_cancelled_agreement_charge: {
        Args: { p_agreement_id: string; p_charge_id: string };
        Returns: undefined;
      };
      save_store_application_draft: {
        Args: {
          p_request_key: string;
          p_customer: Json;
          p_application: Json;
          p_expenses: Json;
          p_existing_application_id?: string;
          p_expected_status?: string;
        };
        Returns: string;
      };
      cancel_agreement: {
        Args: { p_agreement_id: string; p_reason: string };
        Returns: undefined;
      };
      cancel_application: {
        Args: { p_application_id: string; p_reason: string };
        Returns: undefined;
      };
      cancel_due_channel_jobs: {
        Args: { p_channel: string; p_reason: string };
        Returns: number;
      };
      cancel_installment: {
        Args: { p_installment_id: string; p_reason: string; p_reservation_id?: string };
        Returns: undefined;
      };
      cancel_sale: {
        Args: { p_reason: string; p_sale_id: string };
        Returns: undefined;
      };
      cancel_store_announcement: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      cancel_store_fee: {
        Args: { p_fee_id: string; p_reason: string };
        Returns: undefined;
      };
      carnet_installments_to_issue: {
        Args: { p_limit?: number; p_today: string };
        Returns: {
          installment_id: string;
        }[];
      };
      case_followup_aftersales: {
        Args: {
          p_event_id?: string;
          p_page?: number;
          p_sale_id?: string;
          p_status?: string;
          p_token?: string;
        };
        Returns: Json;
      };
      case_followup_customer_decisions: {
        Args: { p_page?: number; p_token: string };
        Returns: Json;
      };
      case_followup_decide: {
        Args: {
          p_expected_total: number;
          p_outcome: string;
          p_public_message: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: string;
      };
      case_followup_history: {
        Args: { p_event_id: string; p_page?: number; p_token?: string };
        Returns: Json;
      };
      case_followup_record: {
        Args: {
          p_event_id: string;
          p_notes: string;
          p_public_message?: string;
          p_request_key: string;
          p_status: string;
        };
        Returns: string;
      };
      case_followup_renegotiation: {
        Args: { p_request_id: string };
        Returns: Json;
      };
      change_collection_promise: {
        Args: {
          p_due_on: string;
          p_id: string;
          p_previous_due_on: string;
          p_previous_status: string;
          p_reason: string;
          p_reopen: boolean;
        };
        Returns: undefined;
      };
      claim_asaas_operation: {
        Args: {
          p_amount: number;
          p_billing: string;
          p_environment: string;
          p_external: string;
          p_hash: string;
          p_key: string;
          p_kind: string;
          p_reference: string;
          p_store: string;
        };
        Returns: Json;
      };
      claim_next_analysis_application: { Args: never; Returns: string | null };
      credit_second_review_status: {
        Args: { p_application_id: string };
        Returns: { decision_id: string; threshold_cents: number; confirmed_at: string | null; can_confirm: boolean }[];
      };
      record_credit_second_review: {
        Args: { p_application_id: string; p_decision_id: string; p_note?: string };
        Returns: undefined;
      };
      set_credit_second_review_threshold: { Args: { p_cents: number }; Returns: undefined };
      claim_collection_send: {
        Args: { p_channels: string[]; p_sale_id: string };
        Returns: string[];
      };
      claim_field_ficha_confirmation: { Args: { p_id: string }; Returns: boolean };
      claim_contract_deliveries: {
        Args: { p_limit?: number };
        Returns: {
          delivery_id: string;
          delivery_token: string;
          payload: Json;
        }[];
      };
      claim_contract_reminders: {
        Args: { p_limit: number };
        Returns: {
          cpf: string;
          email: string;
          name: string;
          phone: string;
          protocol: string;
          sale_id: string;
          store_name: string;
        }[];
      };
      claim_customer_notices: {
        Args: { p_limit?: number };
        Returns: {
          cpf: string;
          details: Json;
          first_name: string;
          id: string;
          kind: string;
          push: boolean;
          whatsapp_phone: string | null;
        }[];
      };
      finish_customer_notice_delivery: {
        Args: { p_channel: string; p_error?: string | null; p_notice_id: string; p_outcome: string };
        Returns: boolean;
      };
      claim_document_precheck: {
        Args: { p_document_id: string };
        Returns: string;
      };
      claim_document_retention: {
        Args: { p_limit?: number };
        Returns: {
          bucket: string;
          id: string;
          object_path: string;
          object_present: boolean;
        }[];
      };
      claim_due_notification_jobs: {
        Args: { p_channels: string[]; p_limit?: number; p_pix?: boolean };
        Returns: {
          amount_cents: number;
          boleto_url: string;
          channel: string;
          customer_email: string | null;
          customer_name: string;
          customer_phone: string;
          digitable_line: string;
          due_on: string;
          job_id: string;
          pay_token: string;
          protocol: string;
          reminder_kind: string;
          reminder_stage: number | null;
          late_fee_bps: number | null;
          late_interest_monthly_bps: number | null;
        }[];
      };
      claim_sale_link_delivery: {
        Args: { p_sale_id: string; p_channel: string; p_token_hash: string };
        Returns: Json;
      };
      claim_expired_store_signup_document_uploads: {
        Args: { p_limit?: number };
        Returns: {
          object_path: string;
          upload_id: string;
        }[];
      };
      claim_manual_contract_delivery: {
        Args: { p_sale_id: string };
        Returns: {
          delivery_id: string;
          delivery_token: string;
          payload: Json;
        }[];
      };
      claim_marketing_material_cleanup: {
        Args: { p_id: string };
        Returns: string;
      };
      claim_monthly_delivery: {
        Args: { p_month: string; p_scope: string };
        Returns: {
          delivery_id: string;
          delivery_token: string;
          payload: Json;
        }[];
      };
      claim_monthly_report: {
        Args: { p_month: string; p_scope: string };
        Returns: boolean;
      };
      claim_operator_alerts: {
        Args: { p_limit?: number };
        Returns: {
          alert_id: string;
          application_id: string;
          customer_first_name: string;
          customer_waiting: boolean;
          installment_count: number;
          protocol: string;
          resubmitted: boolean;
          sale_amount_cents: number;
          store_name: string;
        }[];
      };
      claim_payment_receipts: {
        Args: { p_channels: string[]; p_limit?: number };
        Returns: {
          amount_cents: number;
          channel: string;
          customer_email: string | null;
          customer_name: string;
          customer_phone: string;
          label: string;
          paid_amount_cents: number;
          protocol: string;
          receipt_id: string;
        }[];
      };
      claim_payout_notices: {
        Args: { p_limit?: number };
        Returns: {
          amount_cents: number;
          notice_id: string;
          payout_count: number;
          store_id: string;
        }[];
      };
      claim_promise_deliveries: {
        Args: { p_limit?: number; p_pix?: boolean };
        Returns: {
          delivery_id: string;
          delivery_token: string;
          payload: Json;
        }[];
      };
      claim_promise_reminders: {
        Args: { p_limit?: number; p_pix?: boolean };
        Returns: {
          contact_id: string;
          customer_name: string;
          email: string;
          open_cents: number;
          pay_token: string;
          phone: string;
          protocol: string;
          sale_id: string;
        }[];
      };
      claim_push_due_reminders: {
        Args: { p_limit?: number };
        Returns: {
          amount_cents: number;
          cpf: string;
          due_on: string;
          kind: string;
          store_name: string;
        }[];
      };
      claim_push_due_reminder_jobs: {
        Args: { p_limit?: number };
        Returns: {
          amount_cents: number;
          cpf: string;
          due_on: string;
          installment_id: string;
          kind: string;
          store_name: string;
        }[];
      };
      finish_push_due_reminder: {
        Args: { p_error?: string | null; p_installment_id: string; p_kind: string; p_outcome: string };
        Returns: boolean;
      };
      claim_store_fee_warnings: {
        Args: never;
        Returns: {
          amount_cents: number;
          block_on: string;
          days_before: number;
          fee_id: string;
          store_id: string;
          store_name: string;
        }[];
      };
      claim_store_payout_batches: {
        Args: { p_limit?: number };
        Returns: {
          amount_cents: number;
          batch_id: string;
          key_generation: number;
          payout_count: number;
          payout_destination: string;
          payout_method: string;
          payout_pix_key_type: string;
          store_id: string;
          store_name: string;
        }[];
      };
      issue_collection_payment_link: { Args: { p_sale_id: string }; Returns: string | null };
      set_payout_auto_limit: { Args: { p_limit_cents: number | null }; Returns: undefined };
      claim_automatic_store_advances: {
        Args: { p_balance_cents: number; p_balance_started_at: string };
        Returns: Database["public"]["Functions"]["claim_store_payouts"]["Returns"];
      };
      claim_store_payouts: {
        Args: { p_limit?: number };
        Returns: {
          amount_cents: number;
          installment_number: number;
          key_generation: number;
          payout_destination: string;
          payout_id: string;
          payout_method: string;
          payout_pix_key_type: string;
          protocol: string;
          source: string;
          store_id: string;
          store_name: string;
        }[];
      };
      clear_store_signup_cnpj_card: {
        Args: { p_object_path: string; p_request_id: string };
        Returns: undefined;
      };
      close_collection_promise: {
        Args: { p_contact_id: string; p_reason: string; p_status: string };
        Returns: undefined;
      };
      close_due_promises: { Args: never; Returns: number };
      close_support_ticket: {
        Args: { p_ticket_id: string };
        Returns: undefined;
      };
      collection_queue_today: {
        Args: never;
        Returns: {
          application_id: string;
          broken_promise: boolean;
          customer_name: string;
          last_contact_at: string;
          max_days_late: number;
          overdue_cents: number;
          overdue_count: number;
          phone: string;
          priority: number;
          promised_on: string;
          sale_id: string;
          store_name: string;
        }[];
      };
      collection_recovery: { Args: { p_days: number }; Returns: Json };
      commercial_funnel: {
        Args: {
          p_from: string;
          p_seller?: string;
          p_store?: string;
          p_until: string;
        };
        Returns: Json;
      };
      complete_installment_pix: {
        Args: {
          p_amount_cents?: number;
          p_charge_id?: string;
          p_copy_paste?: string;
          p_expires_at?: string;
          p_id: string;
          p_kind: string;
        };
        Returns: Json;
      };
      complete_reconciliation_link: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_reference: string;
          p_request: string;
        };
        Returns: string;
      };
      complete_sale: {
        Args: { p_application_id: string; p_first_due_on: string };
        Returns: string;
      };
      configure_document_retention: {
        Args: {
          p_approval_days: number;
          p_attachment_days: number;
          p_document_days: number;
          p_reason: string;
          p_rejected_days: number;
          p_version: number;
        };
        Returns: undefined;
      };
      confirm_agreement_proposal: {
        Args: { p_id: string; p_reservation_id?: string };
        Returns: undefined;
      };
      confirm_customer_verification: {
        Args: {
          p_application_id: string;
          p_code_hash: string;
          p_user_id: string;
        };
        Returns: string;
      };
      consume_customer_login_origin: {
        Args: { p_origin_hash: string; p_scope: string };
        Returns: string;
      };
      coordinator_save_seller: {
        Args: {
          p_active: boolean;
          p_full_name: string;
          p_phone: string;
          p_user_id: string;
        };
        Returns: undefined;
      };
      correct_lgpd_request: {
        Args: {
          p_channel: string;
          p_cpf?: string;
          p_id: string;
          p_kind: string;
          p_note: string;
          p_reason: string;
          p_reopen: boolean;
        };
        Returns: undefined;
      };
      correct_open_boleto: {
        Args: {
          p_boleto_url: string;
          p_digitable_line: string;
          p_id: string;
          p_kind: string;
          p_previous_line: string;
          p_previous_url: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      correct_open_store_fee: {
        Args: {
          p_amount_cents: number;
          p_due_on: string;
          p_id: string;
          p_previous_amount: number;
          p_previous_due_on: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      create_agreement: {
        Args: {
          p_charges_on?: string;
          p_discount_bps: number;
          p_entry_cents: number;
          p_first_due_on: string;
          p_installment_count: number;
          p_installment_ids: string[];
          p_note?: string;
          p_reservation_id?: string;
          p_sale_id: string;
        };
        Returns: string;
      };
      create_agreement_proposal: {
        Args: {
          p_discount_bps: number;
          p_entry_cents: number;
          p_first_due_on: string;
          p_installment_count: number;
          p_installment_ids: string[];
          p_note: string;
          p_part_cents: number;
          p_sale_id: string;
          p_total_cents: number;
        };
        Returns: string;
      };
      create_announcement: {
        Args: {
          p_audience: string;
          p_body: string;
          p_segment: string;
          p_store_id: string;
          p_title: string;
        };
        Returns: string;
      };
      create_portal_link: { Args: { p_sale_id: string }; Returns: string };
      create_scheduled_announcement: {
        Args: {
          p_audience: string;
          p_body: string;
          p_segment: string;
          p_store_id: string;
          p_title: string;
          p_visible_from: string;
        };
        Returns: string;
      };
      create_store: {
        Args: { p_name: string; p_slug: string };
        Returns: string;
      };
      create_store_credit_topup: {
        Args: { p_amount_cents: number };
        Returns: string;
      };
      create_store_signup_invite: {
        Args: { p_days: number; p_label: string; p_token_hash: string };
        Returns: string;
      };
      create_targeted_store_signup_invite: {
        Args: {
          p_commission_rate_bps: number | null;
          p_days: number;
          p_label: string;
          p_monthly_fee_cents: number | null;
          p_parent_store_id: string | null;
          p_segment: string | null;
          p_segment_other: string | null;
          p_setup_fee_cents: number | null;
          p_target_email: string | null;
          p_token_hash: string;
        };
        Returns: string;
      };
      create_upload_session: { Args: never; Returns: Json };
      customer_accept_contract: {
        Args: {
          p_full_name: string;
          p_ip: string;
          p_sale_id: string;
          p_sha256: string;
          p_token: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      customer_accept_contract_with_evidence: {
        Args: {
          p_accepted: boolean;
          p_accepted_at: string;
          p_full_name: string;
          p_ip: string;
          p_pdf_path: string;
          p_pdf_sha256: string;
          p_sale_id: string;
          p_sha256: string;
          p_token: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      customer_activity_preferences: {
        Args: { p_token: string };
        Returns: Json;
      };
      customer_agreement_offers: { Args: { p_token: string }; Returns: Json };
      customer_agreement_pix_target: {
        Args: { p_number: number; p_sale_id: string; p_token: string };
        Returns: {
          agreement_installment_id: string;
          amount_cents: number;
          charge_id: string;
          payer_cpf: string;
          payer_email: string;
          payer_name: string;
          pix_copy_paste: string;
          pix_expires_at: string;
          protocol: string;
        }[];
      };
      customer_agreement_proposals: { Args: { p_token: string }; Returns: Json };
      customer_announcements_list: { Args: { p_token: string }; Returns: Json };
      customer_answer_agreement_proposal: {
        Args: { p_accept: boolean; p_id: string; p_token: string };
        Returns: string;
      };
      customer_attachment_access: {
        Args: { p_id: string; p_token: string };
        Returns: string;
      };
      customer_cancel_interest: {
        Args: { p_id: string; p_token: string };
        Returns: boolean;
      };
      customer_contact_info: { Args: { p_token: string }; Returns: Json };
      customer_contact_locked: {
        Args: { p_customer_id: string };
        Returns: boolean;
      };
      customer_contact_prefs: { Args: { p_token: string }; Returns: Json };
      customer_contact_recovery_info: {
        Args: { p_id: string; p_recovery_token: string };
        Returns: Json;
      };
      customer_contract: {
        Args: { p_sale_id: string; p_token: string };
        Returns: Json;
      };
      customer_contract_face_capture_info: {
        Args: { p_sale_id: string; p_token: string };
        Returns: Json;
      };
      submit_customer_contract_face_capture: {
        Args: { p_consent: boolean; p_document_sha256: string; p_frame_sha256: string[]; p_id: string; p_sale_id: string; p_token: string };
        Returns: string;
      };
      record_customer_contract_face_result: {
        Args: { p_evidence: Json; p_face: string; p_id: string; p_spoof: string };
        Returns: string;
      };
      customer_create_request: {
        Args: {
          p_kind: string;
          p_message: string;
          p_sale_id: string;
          p_token: string;
        };
        Returns: string;
      };
      complete_customer_payment_proof: {
        Args: { p_authorizations: Json; p_charge_ids: Json; p_message: string; p_reservation_id: string };
        Returns: Json;
      };
      customer_payment_proof_snapshot: {
        Args: { p_reservation_id: string };
        Returns: Json;
      };
      reconcile_customer_payment_proof_cancellations: {
        Args: { p_authorization_ids: string[]; p_charge_ids: string[]; p_reservation_id: string };
        Returns: undefined;
      };
      customer_data_export: { Args: { p_cpf: string }; Returns: Json };
      customer_installment_bundle: {
        Args: { p_numbers: number[]; p_sale_id: string; p_token: string };
        Returns: Json;
      };
      customer_installment_pix_target: {
        Args: { p_number: number; p_sale_id: string; p_token: string };
        Returns: {
          amount_cents: number;
          charge_id: string;
          has_boleto: boolean;
          installment_id: string;
          payer_cpf: string;
          payer_email: string;
          payer_name: string;
          pix_copy_paste: string;
          pix_expires_at: string;
          protocol: string;
        }[];
      };
      customer_interest_stores: { Args: { p_token: string }; Returns: Json };
      customer_interests_list: { Args: { p_token: string }; Returns: Json };
      customer_interests_page: {
        Args: {
          p_from?: string;
          p_page?: number;
          p_query?: string;
          p_stage?: string;
          p_token: string;
          p_until?: string;
        };
        Returns: Json;
      };
      customer_latest_request: { Args: { p_token: string }; Returns: string };
      customer_lgpd_request: {
        Args: { p_kind: string; p_note: string; p_token: string };
        Returns: string;
      };
      customer_lgpd_requests: { Args: { p_token: string }; Returns: Json };
      customer_login_contacts: {
        Args: { p_cpf: string };
        Returns: {
          email: string | null;
          name: string;
          phone: string;
        }[];
      };
      customer_logout: { Args: { p_token: string }; Returns: undefined };
      customer_logout_others: { Args: { p_token: string }; Returns: number };
      customer_manage_activity: {
        Args: {
          p_action: string;
          p_event_at: string;
          p_key: string;
          p_token: string;
        };
        Returns: string;
      };
      customer_manage_request: {
        Args: {
          p_action: string;
          p_id: string;
          p_message?: string;
          p_token: string;
        };
        Returns: string;
      };
      customer_notices_list: { Args: { p_token: string }; Returns: Json };
      customer_overview: { Args: { p_token: string }; Returns: Json };
      customer_passkey_add: {
        Args: {
          p_challenge: string;
          p_counter: number;
          p_credential_id: string;
          p_device: string;
          p_public_key: string;
          p_token: string;
          p_transports: string[];
        };
        Returns: string;
      };
      customer_passkey_begin: {
        Args: { p_challenge: string; p_token: string };
        Returns: Json;
      };
      customer_passkey_remove: {
        Args: { p_id: string; p_token: string };
        Returns: string;
      };
      customer_passkeys_list: { Args: { p_token: string }; Returns: Json };
      customer_preapproval: { Args: { p_token: string }; Returns: Json };
      customer_pix_automatic_status: {
        Args: { p_token: string; p_sale_id: string; p_environment: string };
        Returns: string | null;
      };
      customer_purchase_extras: {
        Args: { p_sale_id: string; p_token: string };
        Returns: Json;
      };
      customer_push_prefs: { Args: { p_token: string }; Returns: Json };
      customer_push_subscribe: {
        Args: {
          p_auth: string;
          p_endpoint: string;
          p_p256dh: string;
          p_token: string;
        };
        Returns: boolean;
      };
      customer_push_unsubscribe: {
        Args: { p_endpoint: string; p_token: string };
        Returns: undefined;
      };
      customer_rate_purchase: {
        Args: {
          p_comment: string;
          p_sale_id: string;
          p_service_stars: number;
          p_store_stars: number;
          p_token: string;
        };
        Returns: string;
      };
      customer_referrals: { Args: { p_token: string }; Returns: Json };
      customer_renegotiation: {
        Args: {
          p_capacity: number;
          p_count: number;
          p_entry: number;
          p_expected_total?: number;
          p_sale_id: string;
          p_submit?: boolean;
          p_token: string;
        };
        Returns: Json;
      };
      customer_repurchase_consents: { Args: { p_token: string }; Returns: Json };
      customer_request_agreement_offer: {
        Args: { p_count: number; p_sale_id: string; p_token: string };
        Returns: string;
      };
      customer_request_details: { Args: { p_token: string }; Returns: Json };
      customer_request_feedback: {
        Args: {
          p_id: string;
          p_message: string;
          p_reopen: boolean;
          p_stars: number;
          p_token: string;
        };
        Returns: string;
      };
      customer_request_history_pages: {
        Args: { p_focus?: string; p_page?: number; p_request_ids: string[] };
        Returns: Json;
      };
      customer_request_inbox_page: {
        Args: {
          p_filter?: string;
          p_page?: number;
          p_page_size?: number;
          p_query?: string;
          p_store_id?: string;
        };
        Returns: Json;
      };
      customer_sale_payoff: {
        Args: { p_sale_id: string; p_token: string };
        Returns: Json;
      };
      customer_save_interest: {
        Args: {
          p_amount_cents: number;
          p_contact_consent: boolean;
          p_contact_name: string;
          p_contact_phone: string;
          p_description: string;
          p_entry_cents: number;
          p_installment_count: number;
          p_payment_frequency: string;
          p_request_key: string;
          p_store_id: string;
          p_token: string;
        };
        Returns: string;
      };
      customer_self_export: { Args: { p_token: string }; Returns: Json };
      customer_session_lifetime: {
        Args: { p_remember: boolean; p_token_hash: string };
        Returns: undefined;
      };
      customer_session_revoke: {
        Args: { p_id: string; p_token: string };
        Returns: string;
      };
      customer_sessions_list: { Args: { p_token: string }; Returns: Json };
      customer_set_contact_pref: {
        Args: { p_allowed: boolean; p_channel: string; p_token: string };
        Returns: string;
      };
      customer_set_push_pref: {
        Args: { p_days_before: number; p_token: string };
        Returns: string;
      };
      customer_set_repurchase_consent: {
        Args: { p_token: string; p_store_id: string; p_version: number; p_expected_revision: number; p_allowed: boolean };
        Returns: string;
      };
      customer_timeline_inbox: {
        Args: {
          p_kind?: string;
          p_page?: number;
          p_token: string;
          p_unread?: boolean;
        };
        Returns: Json;
      };
      customer_timeline_page: {
        Args: { p_kind?: string; p_page?: number; p_token: string };
        Returns: Json;
      };
      customer_timeline_read: {
        Args: {
          p_event_at: string;
          p_key: string;
          p_read: boolean;
          p_token: string;
        };
        Returns: string;
      };
      decide_sale_cancellation: {
        Args: { p_approve: boolean; p_id: string; p_note: string };
        Returns: undefined;
      };
      document_retention_preview: { Args: never; Returns: Json };
      duplicate_admin_announcement: {
        Args: { p_customer: boolean; p_id: string; p_visible_from: string };
        Returns: string;
      };
      edit_customer_announcement: {
        Args: {
          p_body: string;
          p_id: string;
          p_title: string;
          p_tone: string;
          p_visible_from: string;
          p_visible_until: string;
        };
        Returns: undefined;
      };
      edit_holiday: {
        Args: { p_day: string; p_name: string; p_original_day: string };
        Returns: undefined;
      };
      edit_marketing_material: {
        Args: { p_data: Json; p_id: string };
        Returns: undefined;
      };
      edit_store_announcement: {
        Args: {
          p_audience: string;
          p_body: string;
          p_id: string;
          p_segment: string;
          p_store_id: string;
          p_title: string;
          p_visible_from: string;
        };
        Returns: undefined;
      };
      end_user_sessions: { Args: { p_user_id: string }; Returns: number };
      ensure_monthly_deliveries: { Args: { p_month: string }; Returns: number };
      enqueue_overdue_store_webhooks: { Args: { p_limit?: number }; Returns: number };
      network_unit_contacts: {
        Args: never;
        Returns: {
          store_id: string;
          name: string;
          neighborhood: string | null;
          city: string | null;
          state: string | null;
          is_head_office: boolean;
          phone: string | null;
          email: string | null;
          whatsapp: string | null;
          address: string | null;
        }[];
      };
      update_network_unit_contacts: {
        Args: { p_store_id: string; p_phone: string; p_email: string; p_whatsapp: string };
        Returns: undefined;
      };
      mark_external_provider_payment: { Args: { p_provider: string; p_event_id: string }; Returns: boolean };
      expire_operational_deliveries: { Args: never; Returns: number };
      expire_operator_alerts: { Args: { p_max_age?: string }; Returns: number };
      field_commercial_export: {
        Args: {
          p_month: string;
          p_notice?: string;
          p_owner?: string;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      field_commercial_page: {
        Args: {
          p_agenda?: boolean;
          p_focus?: string;
          p_history_page?: number;
          p_month: string;
          p_notice?: string;
          p_owner?: string;
          p_page?: number;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      field_commission_statement: {
        Args: {
          p_agent?: string;
          p_month: string;
          p_page?: number;
          p_status?: string;
        };
        Returns: Json;
      };
      field_goal_results: { Args: { p_month: string }; Returns: Json };
      field_log_contact: {
        Args: {
          p_id: string;
          p_kind: string;
          p_result: string;
          p_return: string;
        };
        Returns: undefined;
      };
      field_modules_panel: { Args: { p_month: string }; Returns: Json };
      field_opportunity_submit: {
        Args: {
          p_buyer_company?: Json;
          p_consent: boolean;
          p_cpf: string;
          p_hash: string;
          p_id: string;
        };
        Returns: Json;
      };
      field_panel: { Args: never; Returns: Json };
      field_save_goal: {
        Args: {
          p_conversions: number;
          p_month: string;
          p_opportunities: number;
          p_seller: string;
          p_visits: number;
        };
        Returns: undefined;
      };
      field_save_goal_targets: {
        Args: {
          p_conversions: number;
          p_max_delinquency_bps: number | null;
          p_month: string;
          p_opportunities: number;
          p_sales_target_cents: number | null;
          p_seller: string;
          p_visits: number;
        };
        Returns: undefined;
      };
      field_save_opportunity: {
        Args: {
          p_id: string;
          p_interest: string;
          p_name: string;
          p_notes: string;
          p_owner: string;
          p_phone: string;
          p_return: string;
          p_stage: string;
          p_store: string;
        };
        Returns: string;
      };
      field_store_list: { Args: never; Returns: Json };
      financial_report: {
        Args: { p_from: string; p_to: string; p_store_id?: string | null; p_segment?: string | null };
        Returns: {
          commission_cents: number;
          credmais_revenue_cents: number;
          entries_received_cents: number;
          fees_received_cents: number;
          installments_received_cents: number;
          late_charges_cents: number;
          month: string;
          payouts_generated_cents: number;
        }[];
      };
      finish_consultation: {
        Args: {
          p_error_code?: string;
          p_failed_items: string[];
          p_id: string;
          p_provider_cost_cents: number;
          p_results: Json;
          p_status: string;
        };
        Returns: number;
      };
      finish_customer_contact_change: {
        Args: {
          p_actor: string;
          p_cancel?: boolean;
          p_code_hash: string;
          p_id: string;
          p_old_code_hash: string;
          p_recovery_token?: string;
          p_token: string;
        };
        Returns: string;
      };
      finish_document_retention: {
        Args: { p_error?: string; p_id: string };
        Returns: boolean;
      };
      finish_marketing_material_cleanup: {
        Args: { p_id: string; p_path: string; p_success?: boolean };
        Returns: undefined;
      };
      finish_notification_job: {
        Args: {
          p_error_code?: string;
          p_job_id: string;
          p_provider_message_id?: string;
          p_success: boolean;
        };
        Returns: undefined;
      };
      finish_operational_delivery: {
        Args: {
          p_channels: Json;
          p_error?: string;
          p_id: string;
          p_outcome: string;
          p_token: string;
        };
        Returns: boolean;
      };
      finish_operator_alert: {
        Args: { p_alert_id: string; p_error_code?: string; p_sent: boolean };
        Returns: undefined;
      };
      finish_payment_receipt: {
        Args: { p_error_code: string; p_receipt_id: string; p_success: boolean };
        Returns: undefined;
      };
      finish_store_payout: {
        Args: {
          p_error_code?: string;
          p_outcome: string;
          p_payout_id: string;
          p_transfer_id?: string;
        };
        Returns: undefined;
      };
      finish_store_payout_batch: {
        Args: {
          p_batch_id: string;
          p_error_code?: string;
          p_outcome: string;
          p_transfer_id?: string;
        };
        Returns: undefined;
      };
      finish_store_signup_document_upload_cleanup: {
        Args: { p_upload_id: string };
        Returns: undefined;
      };
      flag_document: {
        Args: { p_document_id: string; p_issue: string };
        Returns: undefined;
      };
      flag_payment_review: {
        Args: { p_amount_cents: number; p_charge_id: string; p_outcome: string };
        Returns: undefined;
      };
      flag_unattached_asaas_payment: {
        Args: {
          p_amount_cents: number;
          p_operation: string;
          p_remote_id: string;
        };
        Returns: undefined;
      };
      generate_monthly_fees: { Args: never; Returns: number };
      grant_branch_access: {
        Args: { p_email: string; p_role: string; p_store_id: string };
        Returns: string;
      };
      grant_unit_staff_access: {
        Args: { p_profile: string; p_store_id: string; p_user_id: string };
        Returns: string;
      };
      grant_cpf_preapproval: {
        Args: {
          p_amount_cents: number;
          p_cpf: string;
          p_max_installments: number;
          p_note: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      inspect_reconciliation_link: {
        Args: { p_request: string };
        Returns: Json;
      };
      inspect_reconciliation_payment: { Args: { p_id: string }; Returns: Json };
      manage_application_record: {
        Args: { p_action: string; p_id: string };
        Returns: string;
      };
      manage_catalog_product: {
        Args: { p_action: string; p_id: string };
        Returns: string;
      };
      manage_customer_registration: {
        Args: { p_action: string; p_id: string };
        Returns: undefined;
      };
      manage_customer_request: {
        Args: { p_action: string; p_id: string; p_reason: string };
        Returns: undefined;
      };
      manage_own_notifications: {
        Args: { p_action: string; p_ids: string[] };
        Returns: number;
      };
      manage_report_preset: {
        Args: {
          p_action: string;
          p_definition?: Json;
          p_id?: string;
          p_title?: string;
        };
        Returns: string;
      };
      manage_scheduled_notification: {
        Args: {
          p_cancel: boolean;
          p_id: string;
          p_previous_on: string;
          p_reason: string;
          p_scheduled_on: string;
        };
        Returns: undefined;
      };
      mark_agreement_installment_paid: {
        Args: {
          p_id: string;
          p_note?: string;
          p_paid_on: string;
          p_received_cents?: number;
          p_reservation_id?: string | null;
        };
        Returns: undefined;
      };
      mark_announcement_read: { Args: { p_id: string }; Returns: undefined };
      mark_customer_contact_delivery: {
        Args: { p_accepted: boolean; p_id: string };
        Returns: undefined;
      };
      mark_entry_paid: {
        Args: { p_note: string | null; p_paid_on: string; p_reservation_id: string; p_sale_id: string };
        Returns: undefined;
      };
      mark_installment_paid: {
        Args: {
          p_installment_id: string;
          p_note: string | null;
          p_paid_on: string;
          p_received_cents: number | null;
          p_reservation_id: string;
        };
        Returns: undefined;
      };
      invalidate_manual_payment_pix: { Args: { p_reservation_id: string }; Returns: undefined };
      reconcile_manual_payment_writeoff_cancellations: {
        Args: { p_authorization_ids: string[]; p_charge_ids: string[]; p_reservation_id: string };
        Returns: undefined;
      };
      mark_store_fee_paid: {
        Args: { p_fee_id: string; p_note?: string | null; p_paid_on: string; p_request_id?: string };
        Returns: string;
      };
      pending_ledger_approvals: {
        Args: { p_page?: number };
        Returns: {
          id: string;
          action: string;
          object_id: string;
          store_id: string;
          store_name: string;
          amount_cents: number;
          requested_at: string;
          requested_by_me: boolean;
          review_details: Json;
        }[];
      };
      manual_payment_approval: {
        Args: { p_id: string };
        Returns: Json;
      };
      pending_financial_setting_approvals: {
        Args: { p_page?: number };
        Returns: {
          id: string;
          action: string;
          store_name: string | null;
          requested_at: string;
          requested_by_me: boolean;
          review_details: Json;
        }[];
      };
      approve_financial_settings: { Args: { p_id: string }; Returns: string };
      revert_platform_settings: { Args: { p_event: string; p_keys: string[] }; Returns: string };
      platform_tariff_schedule: { Args: Record<PropertyKey, never>; Returns: { effective_on: string; blocked_reason: string | null }[] };
      pending_asaas_refund_approvals: {
        Args: { p_events: string[] };
        Returns: {
          event_id: string;
          id: string;
          requested_by_me: boolean;
          amount_cents: number;
          reason: string;
        }[];
      };
      asaas_refund_case: {
        Args: { p_id: string };
        Returns: { event_id: string; charge_id: string; outcome: string; amount_cents: number }[];
      };
      reopen_asaas_refunded_installment: {
        Args: { p_id: string; p_refunded_cents: number; p_reason?: string; p_request_id?: string };
        Returns: string;
      };
      module_export: {
        Args: { p_filters?: Json; p_module: string };
        Returns: Json;
      };
      monthly_closing: { Args: { p_month: string }; Returns: Json };
      monthly_closing_by_store: {
        Args: { p_month: string };
        Returns: {
          commission_cents: number;
          fees_cents: number;
          name: string;
          payouts_cents: number;
          received_cents: number;
          result_cents: number;
          store_id: string;
        }[];
      };
      current_unit: {
        Args: never;
        Returns: {
          role: string;
          staff_permissions: Json;
          staff_profile: string | null;
          store_id: string | null;
          units: number;
        }[];
      };
      my_units: {
        Args: never;
        Returns: {
          active: boolean;
          billing: string | null;
          billing_start: string | null;
          blocked: boolean | null;
          city: string | null;
          is_first: boolean;
          name: string;
          open_fees: number | null;
          overdue_fees: number | null;
          role: string;
          state: string | null;
          store_id: string;
        }[];
      };
      my_unit_requests: {
        Args: never;
        Returns: {
          city: string | null;
          id: string;
          name: string | null;
          reason: string | null;
          state: string | null;
          status: string;
          submitted_at: string;
        }[];
      };
      submit_unit_signup: { Args: { p_data: Json }; Returns: string };
      matrix_branch_payout_preview: { Args: { p_request_id?: string }; Returns: Json };
      submit_matrix_branch_signup: { Args: { p_data: Json }; Returns: string };
      publish_store_network_catalog: { Args: { p_branch_id: string; p_product_ids: string[]; p_price_editable: boolean }; Returns: Json };
      adjust_store_product_prices: { Args: { p_adjustment_bps: number; p_items: Json }; Returns: Json };
      purge_expired_import_rows: { Args: { p_limit?: number }; Returns: number };
      preview_store_product_import: { Args: { p_rows: Json; p_mode?: string; p_origin?: string }; Returns: string };
      apply_store_product_import: { Args: { p_job_id: string }; Returns: Json };
      preview_store_customer_import: {
        Args: { p_rows: Json; p_basis_confirmed: boolean; p_mode?: string; p_origin?: string };
        Returns: string;
      };
      apply_store_customer_import: { Args: { p_job_id: string }; Returns: Json };
      save_store_import_column_model: { Args: { p_kind: string; p_name: string; p_columns: Json }; Returns: string };
      export_store_import_errors: {
        Args: { p_job_id: string };
        Returns: { row_number: number; source_line: number | null; error_codes: string[] }[];
      };
      export_store_import_error_report: { Args: { p_job_id: string }; Returns: Json };
      start_store_bulk_import: {
        Args: { p_job_id: string; p_kind: string; p_origin: string; p_mode: string; p_total_rows: number; p_basis_confirmed: boolean };
        Returns: string;
      };
      append_store_bulk_import: { Args: { p_job_id: string; p_offset: number; p_rows: Json }; Returns: number };
      prepare_store_bulk_import: { Args: { p_job_id: string }; Returns: undefined };
      queue_store_bulk_import: { Args: { p_job_id: string }; Returns: undefined };
      read_store_bulk_import: { Args: { p_job_id: string; p_after?: number }; Returns: Json };
      process_store_bulk_import_batch: { Args: Record<PropertyKey, never>; Returns: Json };
      preview_store_nfe_import: { Args: { p_rows: Json; p_margin_bps: number; p_stock?: boolean }; Returns: string };
      get_store_nfe_margin_default: { Args: Record<PropertyKey, never>; Returns: number | null };
      set_store_nfe_margin_default: { Args: { p_store_id: string; p_margin_bps: number | null }; Returns: boolean };
      apply_store_nfe_import: { Args: { p_job_id: string }; Returns: Json };
      list_store_api_keys: {
        Args: { p_store_id: string };
        Returns: {
          id: string;
          name: string;
          environment: string;
          prefix: string;
          scopes: string[];
          created_at: string;
          last_used_at: string | null;
          revoked_at: string | null;
        }[];
      };
      get_store_api_monthly_usage: {
        Args: { p_store_id: string };
        Returns: { month_start: string; live_requests: number; test_requests: number }[];
      };
      create_store_api_key: {
        Args: { p_store_id: string; p_request_id: string; p_name: string; p_environment: string; p_scopes: string[] };
        Returns: string | null;
      };
      revoke_store_api_key: { Args: { p_store_id: string; p_key_id: string }; Returns: boolean };
      list_store_webhooks: {
        Args: { p_store_id: string };
        Returns: { id: string; endpoint_url: string; enabled: boolean; created_at: string }[];
      };
      install_store_webhook: {
        Args: { p_store_id: string; p_request_id: string; p_url: string; p_secret_box: string; p_confirmed: boolean };
        Returns: boolean;
      };
      disable_store_webhook: { Args: { p_store_id: string; p_endpoint_id: string }; Returns: boolean };
      list_store_webhook_deliveries: {
        Args: { p_store_id: string };
        Returns: {
          delivery_id: string;
          event_type: string;
          status: string;
          attempt: number;
          created_at: string;
          next_attempt_at: string;
          last_status: number | null;
          last_error: string | null;
          can_retry: boolean;
        }[];
      };
      retry_store_webhook: { Args: { p_store_id: string; p_delivery_id: string }; Returns: boolean };
      claim_store_webhooks: {
        Args: { p_limit?: number };
        Returns: {
          delivery_id: string;
          lease_id: string;
          store_id: string;
          endpoint_id: string;
          endpoint_url: string;
          secret_box: string;
          event: Json;
        }[];
      };
      finish_store_webhook: {
        Args: { p_delivery_id: string; p_lease_id: string; p_http_status: number | null; p_error: string | null };
        Returns: boolean;
      };
      authorize_store_api_request: {
        Args: { p_key_hash: string; p_origin_hash: string; p_environment: string; p_scope: string };
        Returns: Json;
      };
      read_store_api_product: { Args: { p_key_id: string; p_sku: string }; Returns: Json | null };
      import_store_api_products: { Args: { p_key_id: string; p_idempotency_key: string; p_rows: Json; p_mode: string }; Returns: Json };
      import_store_api_customers: {
        Args: { p_key_id: string; p_idempotency_key: string; p_rows: Json; p_mode: string; p_basis_confirmed: boolean };
        Returns: Json;
      };
      lookup_store_api_resource: { Args: { p_key_id: string; p_resource: string; p_lookup: string }; Returns: Json | null };
      list_store_api_resources: {
        Args: {
          p_key_id: string;
          p_resource: string;
          p_since: string;
          p_limit: number;
          p_before_at: string | null;
          p_before_id: string | null;
        };
        Returns: Json;
      };
      list_store_api_changes: {
        Args: {
          p_key_id: string;
          p_resource: string;
          p_since: string;
          p_limit: number;
          p_after_at: string | null;
          p_after_id: string | null;
        };
        Returns: Json;
      };
      purge_store_api_request_buckets: { Args: never; Returns: number };
      store_customer_transfer_options: { Args: { p_customer_id: string }; Returns: Json };
      can_edit_delegated_branch_team: { Args: never; Returns: boolean };
      network_branch_team_managers: {
        Args: { p_store_id?: string };
        Returns: { store_id: string; user_id: string; name: string; delegated: boolean }[];
      };
      set_network_branch_team_delegation: { Args: { p_store_id: string; p_user_id: string; p_enabled: boolean }; Returns: undefined };
      save_delegated_branch_staff_permissions: { Args: { p_user_id: string; p_permissions: Json }; Returns: undefined };
      request_store_customer_transfer: { Args: { p_customer_id: string; p_destination_store_id: string }; Returns: string };
      request_customer_duplicate_review: { Args: { p_customer_id: string; p_other_id: string; p_reason: string }; Returns: Json };
      operator_customer_duplicate_review: { Args: { p_ticket_id: string }; Returns: Json };
      finish_store_customer_transfer: { Args: { p_customer_id: string; p_transfer_id: string; p_action: string }; Returns: string };
      customer_network_transfers: { Args: { p_token: string }; Returns: Json };
      respond_customer_network_transfer: {
        Args: { p_token: string; p_transfer_id: string; p_accept: boolean; p_version: number };
        Returns: string;
      };
      my_max_installments: { Args: never; Returns: number };
      notify_broken_promises: { Args: never; Returns: number };
      notify_due_tasks: { Args: never; Returns: number };
      notify_expiring_approvals: { Args: never; Returns: number };
      expire_application_approvals: { Args: { p_limit?: number }; Returns: number };
      notify_expiring_preapprovals: { Args: never; Returns: number };
      notify_lgpd_due: { Args: never; Returns: number };
      notify_scheduled_announcements: { Args: never; Returns: number };
      open_support_ticket: {
        Args: {
          p_application_id?: string;
          p_body: string;
          p_store_id?: string;
          p_subject: string;
        };
        Returns: string;
      };
      open_payout_dispute: { Args: { p_payout_id: string; p_reason: string; p_expected_cents: number }; Returns: Json };
      operator_alert_phones: { Args: never; Returns: string };
      operator_whatsapp_senders: {
        Args: never;
        Returns: { created_at: string; instance_name: string; priority: number }[];
      };
      operator_whatsapp_sender_registry_managed: {
        Args: never;
        Returns: boolean;
      };
      get_whatsapp_sender_config: {
        Args: never;
        Returns: Json;
      };
      remove_operator_whatsapp_sender: {
        Args: { p_instance_name: string };
        Returns: boolean;
      };
      operator_analysis_queue: {
        Args: {
          p_filter?: string;
          p_max?: number;
          p_min?: number;
          p_mine?: boolean;
          p_order?: string;
          p_page?: number;
          p_query?: string;
          p_store?: string;
        };
        Returns: Json;
      };
      operator_cash_forecast: {
        Args: never;
        Returns: {
          agreements_cents: number;
          installments_cents: number;
          month: string;
          overdue_cents: number;
        }[];
      };
      operator_collection_productivity: {
        Args: { p_from: string; p_to: string };
        Returns: {
          user_id: string;
          display_name: string;
          active: boolean;
          contacts: number;
          promises: number;
          recovered_installments: number;
          recovered_cents: number;
        }[];
      };
      operator_customer_contact_info: {
        Args: { p_customer_id: string };
        Returns: Json;
      };
      operator_customer_similarity_badges: {
        Args: { p_application_ids: string[] };
        Returns: { application_id: string; group_id: string; reason: string }[];
      };
      operator_customer_similarity_comparison: {
        Args: { p_group_id: string; p_page?: number; p_application_id?: string };
        Returns: Json;
      };
      operator_customer_similarity_groups: { Args: { p_page?: number; p_dismissed?: boolean }; Returns: Json };
      operator_customer_list: {
        Args: {
          p_filter: string;
          p_limit: number;
          p_offset: number;
          p_search: string;
          p_store_id?: string;
        };
        Returns: Json;
      };
      operator_charge_timeline: {
        Args: { p_charge_id: string };
        Returns: { event: string; happened_at: string; amount_cents: number | null; reference: string | null }[];
      };
      operator_finance_customer: { Args: { p_customer_id: string }; Returns: Json };
      operator_search_customers: {
        Args: { p_search: string };
        Returns: { id: string; store_id: string; full_name: string; cpf: string; phone: string }[];
      };
      operator_dashboard: {
        Args: { p_since: string };
        Returns: {
          applications: number;
          approved: number;
          avg_review_minutes: number;
          cancelled: number;
          credmais_share_cents: number;
          open_cents: number;
          overdue_cents: number;
          payout_completed_cents: number;
          payout_pending_cents: number;
          received_cents: number;
          rejected: number;
          sales: number;
          sold_cents: number;
          store_active: boolean;
          store_id: string;
          store_name: string;
        }[];
      };
      operator_deadline_summary: { Args: never; Returns: Json };
      operator_fee_months: {
        Args: { p_from: string; p_to: string };
        Returns: { month: string; invoice_count: number; paid_count: number; paid_cents: number }[];
      };
      operator_field_summary: { Args: never; Returns: Json };
      operator_function_profile: { Args: never; Returns: Json };
      operator_function_team: { Args: never; Returns: { user_id: string; email: string; operator_function: string; active: boolean }[] };
      operator_function_collection: { Args: { p_page?: number }; Returns: Json };
      operator_function_support: { Args: { p_page?: number; p_ticket_id?: string }; Returns: Json };
      operator_function_audit: { Args: { p_page?: number; p_application_id?: string }; Returns: Json };
      operator_function_reply_support: { Args: { p_ticket_id: string; p_body: string }; Returns: boolean };
      authorize_operator_function_audit_document: { Args: { p_document_id: string }; Returns: string | null };
      set_operator_function_access: { Args: { p_user_id: string; p_function: string; p_active: boolean }; Returns: boolean };
      operator_inbox_messages: {
        Args: never;
        Returns: {
          application_id: string;
          body: string;
          created_at: string;
          protocol: string;
          store_name: string;
        }[];
      };
      operator_insights: { Args: { p_days: number }; Returns: Json };
      operator_link_customer_similarity: {
        Args: { p_group_id: string; p_customer_id: string; p_other_customer_id: string };
        Returns: boolean;
      };
      operator_review_customer_similarity: { Args: { p_group_id: string; p_revision: string; p_undo?: boolean }; Returns: boolean };
      operator_invalid_contacts: {
        Args: never;
        Returns: {
          cpf: string;
          customer_id: string;
          email: string | null;
          full_name: string;
          phone: string;
          problems: string[];
          store_name: string;
        }[];
      };
      operator_mfa_required: { Args: never; Returns: boolean };
      store_owner_mfa_required: { Args: never; Returns: boolean };
      operator_monthly_series: {
        Args: { p_months?: number; p_store_id?: string };
        Returns: {
          applications: number;
          approved: number;
          month: string;
          overdue_cents: number;
          rejected: number;
          sales: number;
          sold_cents: number;
        }[];
      };
      operator_sales_monthly_totals: {
        Args: { p_months?: number; p_store_id?: string | null };
        Returns: { month: string; sold_cents: number }[];
      };
      operator_advance_queue: {
        Args: {
          p_page?: number;
          p_size?: number;
        };
        Returns: Json;
      };
      operator_overdue_workbench: {
        Args: {
          p_query: string;
          p_store_id: string | null;
          p_min_days: number;
          p_max_days: number | null;
          p_page: number;
          p_selected: string | null;
        };
        Returns: Json;
      };
      operator_payout_page: {
        Args: {
          p_export?: boolean;
          p_from?: string;
          p_page?: number;
          p_query?: string;
          p_statuses?: string[];
          p_store_id?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      operator_change_preapproval_batch: { Args: { p_ids: string[]; p_validities: string[]; p_operation: string }; Returns: number };
      operator_preapproval_list: {
        Args: {
          p_filter?: string;
          p_page?: number;
          p_page_size?: number;
          p_query?: string;
        };
        Returns: {
          amount_cents: number;
          cpf: string;
          created_at: string;
          full_name: string;
          id: string;
          max_installments: number;
          note: string;
          revoked_at: string;
          total_count: number;
          valid_until: string;
        }[];
      };
      operator_preapproval_summary: { Args: never; Returns: Json };
      operator_preapproval_candidates: {
        Args: never;
        Returns: { id: string; cpf: string; full_name: string; store_id: string; store_name: string }[];
      };
      operator_preapproval_campaign: {
        Args: { p_store_id: string; p_after?: string | null };
        Returns: {
          id: string;
          cpf: string;
          full_name: string;
          phone: string | null;
          amount_cents: number;
          max_installments: number | null;
          valid_until: string;
        }[];
      };
      operator_store_directory_metrics: {
        Args: { p_stores: string[]; p_since: string };
        Returns: {
          store_id: string;
          sold_cents: number;
          open_cents: number;
          overdue_cents: number;
          open_count: number;
          blocked: boolean;
        }[];
      };
      operator_store_directory_snapshot: { Args: { p_since: string }; Returns: Json };
      operator_ratings_totals: {
        Args: { p_store_id: string | null; p_score: number | null; p_comments: boolean };
        Returns: { group_name: string; stars: number; total: number }[];
      };
      operator_cpf_principal: { Args: { p_cpf: string }; Returns: number };
      operator_queue_deadline_alerts: { Args: never; Returns: Json };
      operator_reconciliation: {
        Args: { p_kind?: string; p_limit?: number };
        Returns: {
          amount_cents: number;
          charge_id: string;
          happened_at: string;
          kind: string;
          outcome: string;
          ref: string;
          store_id: string;
          store_name: string;
        }[];
      };
      operator_reconciliation_page: {
        Args: { p_kind?: string; p_page?: number };
        Returns: Json;
      };
      operator_reconciliation_summary: {
        Args: never;
        Returns: {
          amount_cents: number;
          item_count: number;
          kind: string;
        }[];
      };
      operator_referrals: {
        Args: { p_page: number; p_status: string };
        Returns: Json;
      };
      operator_review_times: {
        Args: { p_since: string };
        Returns: {
          avg_minutes: number;
          decisions: number;
          operator_id: string;
        }[];
      };
      operator_similar_customers: {
        Args: never;
        Returns: {
          customers: Json;
          match_key: string;
          reason: string;
        }[];
      };
      operator_store_goals: {
        Args: { p_month: string };
        Returns: {
          sold_cents: number;
          store_id: string;
          target_cents: number;
        }[];
      };
      operator_task_queue: {
        Args: {
          p_page?: number;
          p_priority?: string;
          p_query?: string;
          p_scope?: string;
          p_status?: string;
        };
        Returns: Json;
      };
      operator_task_queue_case: {
        Args: {
          p_page?: number;
          p_priority?: string;
          p_protocol_id: string;
          p_protocol_type: string;
          p_query?: string;
          p_scope?: string;
          p_status?: string;
        };
        Returns: Json;
      };
      operator_task_queue_complete: {
        Args: { p_done: boolean; p_expected_updated_at: string; p_id: string };
        Returns: undefined;
      };
      store_monthly_fee_receipt: { Args: { p_fee_id: string }; Returns: Json };
      operator_task_queue_save: {
        Args: {
          p_assignee_id: string;
          p_due_at: string;
          p_expected_updated_at: string;
          p_id: string;
          p_priority: string;
          p_title: string;
        };
        Returns: Json;
      };
      operator_task_queue_save_linked: {
        Args: {
          p_assignee_id: string;
          p_due_at: string;
          p_expected_updated_at: string;
          p_id: string;
          p_priority: string;
          p_protocol_id: string;
          p_protocol_type: string;
          p_title: string;
        };
        Returns: Json;
      };
      operator_settings_history: {
        Args: { p_scope?: string; p_actor?: string; p_page?: number };
        Returns: Json;
      };
      operator_store_signup_invitation: { Args: { p_store_id: string; p_claim?: boolean }; Returns: Json };
      attach_automatic_pix_fallback: {
        Args: {
          p_operation: string;
          p_authorization: string;
          p_instruction: string;
          p_remote_id: string;
          p_amount_cents: number;
          p_code: string;
          p_expiry: string;
        };
        Returns: string;
      };
      access_review_status: { Args: { p_area: string }; Returns: Json };
      record_access_review: { Args: { p_area: string }; Returns: boolean };
      operator_team: {
        Args: never;
        Returns: {
          active: boolean;
          created_at: string;
          email: string;
          last_sign_in_at: string;
          mfa_enabled: boolean;
          operator_role: string;
          user_id: string;
        }[];
      };
      operator_treasury_horizons: { Args: never; Returns: Json };
      operator_service_report: { Args: never; Returns: Json };
      operator_customer_request_inbox: {
        Args: {
          p_filter: string;
          p_page: number;
          p_page_size: number;
          p_query: string;
          p_request_id?: string;
          p_store_id?: string;
        };
        Returns: Json;
      };
      operator_customer_inbox_metrics: { Args: never; Returns: Json };
      operator_treasury_summary: { Args: { p_month: string }; Returns: Json };
      operator_completed_payout_totals: {
        Args: { p_from: string; p_to: string };
        Returns: { amount_cents: number; commission_cents: number }[];
      };
      operator_receipt_components: {
        Args: { p_from: string; p_to: string; p_store_id: string | null; p_segment: string | null };
        Returns: Json;
      };
      operator_statement_ai_usage: {
        Args: { p_from: string; p_to: string; p_store_id: string | null; p_segment: string | null };
        Returns: Json;
      };
      orphan_customer_attachment_objects: {
        Args: { p_limit?: number };
        Returns: {
          object_name: string;
        }[];
      };
      orphan_document_objects: {
        Args: { p_limit?: number };
        Returns: {
          object_name: string;
        }[];
      };
      orphan_support_attachment_objects: {
        Args: { p_limit?: number };
        Returns: {
          object_name: string;
        }[];
      };
      overdue_buckets: {
        Args: { p_maxs: number[]; p_mins: number[] };
        Returns: {
          amount_cents: number;
          bucket: number;
          item_count: number;
        }[];
      };
      operator_portfolio_report: { Args: { p_store_id: string | null; p_segment: string | null }; Returns: Json };
      configure_operator_provision: { Args: { p_expected_version: number; p_rates: number[] }; Returns: string };
      passkey_login: {
        Args: {
          p_challenge: string;
          p_counter: number;
          p_credential_id: string;
          p_token_hash: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      passkey_login_challenge: {
        Args: { p_challenge: string };
        Returns: undefined;
      };
      passkey_lookup: { Args: { p_credential_id: string }; Returns: Json };
      pay_field_commissions_with_reference: {
        Args: { p_agent_id: string; p_expected_total_cents: number; p_reference: string };
        Returns: Json;
      };
      pay_field_commissions: { Args: { p_agent_id: string; p_expected_total_cents: number }; Returns: Json };
      pay_link_agreement_pix_target: {
        Args: { p_number: number; p_token: string };
        Returns: {
          agreement_installment_id: string;
          amount_cents: number;
          charge_id: string;
          payer_cpf: string;
          payer_email: string;
          payer_name: string;
          pix_copy_paste: string;
          pix_expires_at: string;
          protocol: string;
        }[];
      };
      pay_link_bundle: {
        Args: { p_numbers: number[]; p_token: string };
        Returns: Json;
      };
      pay_link_installment_pix_target: {
        Args: { p_number: number; p_token: string };
        Returns: {
          amount_cents: number;
          charge_id: string;
          has_boleto: boolean;
          installment_id: string;
          payer_cpf: string;
          payer_email: string;
          payer_name: string;
          pix_copy_paste: string;
          pix_expires_at: string;
          protocol: string;
        }[];
      };
      pay_link_view: { Args: { p_token: string }; Returns: Json };
      payout_monthly: {
        Args: { p_months?: number };
        Returns: {
          completed_cents: number;
          month: string;
          payouts: number;
        }[];
      };
      payout_status_summary: {
        Args: never;
        Returns: {
          amount_cents: number;
          item_count: number;
          status: string;
        }[];
      };
      payout_summary: {
        Args: { p_store_id?: string };
        Returns: {
          amount_cents: number;
          payout_count: number;
          status: string;
        }[];
      };
      portal_accept_contract: {
        Args: { p_accepted: boolean; p_full_name: string; p_sha256: string; p_token: string };
        Returns: string;
      };
      portal_accept_contract_with_evidence: {
        Args: {
          p_accepted: boolean;
          p_accepted_at: string;
          p_full_name: string;
          p_ip: string;
          p_pdf_path: string;
          p_pdf_sha256: string;
          p_sha256: string;
          p_token: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      portal_agreement_pix_target: {
        Args: { p_number: number; p_token: string };
        Returns: {
          agreement_installment_id: string;
          amount_cents: number;
          charge_id: string;
          payer_cpf: string;
          payer_email: string;
          payer_name: string;
          pix_copy_paste: string;
          pix_expires_at: string;
          protocol: string;
        }[];
      };
      portal_contract: { Args: { p_token: string }; Returns: Json };
      portal_installment_pix_target: {
        Args: { p_number: number; p_token: string };
        Returns: {
          amount_cents: number;
          charge_id: string;
          has_boleto: boolean;
          installment_id: string;
          payer_cpf: string;
          payer_email: string;
          payer_name: string;
          pix_copy_paste: string;
          pix_expires_at: string;
          protocol: string;
        }[];
      };
      portal_view: { Args: { p_token: string }; Returns: Json };
      post_application_message: {
        Args: { p_application_id: string; p_body: string };
        Returns: undefined;
      };
      public_legal_info: { Args: never; Returns: Json };
      public_partner_stores: {
        Args: never;
        Returns: {
          city: string;
          name: string;
          segment: string;
          slug: string;
          state: string;
          whatsapp: string;
        }[];
      };
      public_referral_name: { Args: { p_code: string }; Returns: string };
      public_referral_program: { Args: never; Returns: string };
      public_simulation_rates: { Args: never; Returns: Json };
      public_store_page: { Args: { p_slug: string }; Returns: Json };
      public_store_products: {
        Args: { p_slug: string };
        Returns: {
          category: string;
          entry_cents: number;
          installment_count: number;
          name: string;
          payment_frequency: string;
          photo_path: string;
          price_cents: number;
        }[];
      };
      public_store_visit: {
        Args: { p_slug: string; p_source: string };
        Returns: undefined;
      };
      public_support_info: { Args: never; Returns: Json };
      publish_marketing_material: {
        Args: {
          p_audience: string;
          p_caption: string;
          p_description: string;
          p_ends_on: string;
          p_kind: string;
          p_mime: string;
          p_object_path: string;
          p_segment: string;
          p_size: number;
          p_starts_on: string;
          p_store_id?: string;
          p_title: string;
        };
        Returns: string;
      };
      purge_expired_application_documents: {
        Args: { p_limit?: number };
        Returns: number;
      };
      push_subscribe: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string };
        Returns: undefined;
      };
      rate_application: {
        Args: { p_application_id: string; p_comment: string; p_rating: number };
        Returns: undefined;
      };
      reanalyze_store_signup: {
        Args: { p_document_path?: string; p_id: string; p_reason: string };
        Returns: string;
      };
      read_audited_sale_contract: {
        Args: { p_sale_id: string };
        Returns: {
          status: string;
          template_version: number;
          body: string;
          body_sha256: string;
          created_at: string;
          accepted_at: string | null;
          accepted_name: string | null;
          accepted_ip: string | null;
          accepted_user_agent: string | null;
          accepted_pdf_sha256: string | null;
          accepted_channel: string | null;
        }[];
      };
      reassign_field_seller: {
        Args: {
          p_coordinator_id: string;
          p_id: string;
          p_previous_coordinator: string;
          p_reason: string;
        };
        Returns: undefined;
      };
      receivables_aging: {
        Args: never;
        Returns: {
          current_cents: number;
          d1_30_cents: number;
          d31_60_cents: number;
          d61_90_cents: number;
          d90_plus_cents: number;
          overdue_count: number;
          store_id: string;
          store_name: string;
        }[];
      };
      record_collection_contact: {
        Args: {
          p_channel: string;
          p_installment_id: string;
          p_note: string;
          p_outcome: string;
          p_promised_on: string;
          p_sale_id: string;
        };
        Returns: string;
      };
      refresh_customer_similarity_signals: { Args: { p_limit?: number }; Returns: number };
      record_external_reconciliation: {
        Args: {
          p_evidence: string;
          p_expected_outcome: string;
          p_kind: string;
          p_reason: string;
          p_ref: string;
          p_resolution: string;
        };
        Returns: undefined;
      };
      enqueue_asaas_webhook: {
        Args: { p_environment: string; p_event_id: string; p_event_type: string; p_remote_id: string; p_contract_id?: string | null };
        Returns: string;
      };
      claim_asaas_webhooks: {
        Args: { p_environment: string; p_limit?: number };
        Returns: {
          event_id: string;
          lease_id: string;
          event_type: string;
          remote_id: string;
          contract_id: string | null;
          received_at: string;
          processed_at: string | null;
        }[];
      };
      finish_asaas_webhook: { Args: { p_event_id: string; p_lease_id: string; p_outcome: string | null }; Returns: boolean };
      record_provider_request: {
        Args: {
          p_provider: string;
          p_finished_at: string;
          p_elapsed_ms: number;
          p_ok: boolean;
        };
        Returns: undefined;
      };
      record_heartbeat: {
        Args: {
          p_details?: Json;
          p_error?: string;
          p_job: string;
          p_ok: boolean;
        };
        Returns: undefined;
      };
      record_payout_event: {
        Args: {
          p_error_code?: string;
          p_event_id: string;
          p_provider: string;
          p_success: boolean;
          p_transfer_id: string;
        };
        Returns: string;
      };
      record_provider_payment: {
        Args: {
          p_amount_cents: number;
          p_charge_id: string;
          p_event_id: string;
          p_paid_at: string;
          p_provider: string;
        };
        Returns: string;
      };
      record_referral: {
        Args: { p_code: string; p_pre_application_id: string };
        Returns: undefined;
      };
      record_sale_links_sent: {
        Args: { p_channels: string[]; p_sale_id: string };
        Returns: undefined;
      };
      regenerate_sale_contract: {
        Args: { p_sale_id: string };
        Returns: undefined;
      };
      register_agreement_boleto: {
        Args: { p_boleto_url: string; p_digitable_line?: string; p_id: string };
        Returns: undefined;
      };
      register_customer_attachment: {
        Args: {
          p_mime: string;
          p_object_path: string;
          p_request_id: string;
          p_size: number;
          p_token: string;
        };
        Returns: string;
      };
      claim_contract_pdf: {
        Args: { p_sale_id: string; p_body_sha256: string; p_claim_id: string };
        Returns: string;
      };
      release_contract_pdf: {
        Args: { p_sale_id: string; p_claim_id: string };
        Returns: undefined;
      };
      register_customer_attachment_version: {
        Args: {
          p_mime: string | null;
          p_object_path: string | null;
          p_previous_id: string | null;
          p_request_id: string;
          p_size: number | null;
          p_token: string;
        };
        Returns: string;
      };
      register_installment_boleto: {
        Args: {
          p_boleto_url: string;
          p_digitable_line?: string;
          p_installment_id: string;
        };
        Returns: undefined;
      };
      register_store: { Args: { p_data: Json }; Returns: string };
      register_store_fee_boleto: {
        Args: {
          p_boleto_url: string;
          p_digitable_line?: string;
          p_fee_id: string;
        };
        Returns: undefined;
      };
      register_upload_session_file: {
        Args: {
          p_mime: string;
          p_object_path: string;
          p_session_id: string;
          p_size: number;
          p_slot: string;
        };
        Returns: undefined;
      };
      reject_store_signup: {
        Args: { p_reason: string; p_request_id: string };
        Returns: undefined;
      };
      release_collection_send: {
        Args: { p_channels: string[]; p_sale_id: string };
        Returns: undefined;
      };
      release_entry_charge: {
        Args: { p_charge_id: string; p_sale_id: string };
        Returns: undefined;
      };
      release_sale_payment_creation: {
        Args: { p_reservation_id: string };
        Returns: undefined;
      };
      release_sale_cancellation: {
        Args: { p_sale_id: string };
        Returns: undefined;
      };
      release_store_signup_document_upload: {
        Args: { p_upload_id: string };
        Returns: undefined;
      };
      remember_asaas_charge: {
        Args: { p_operation: string };
        Returns: undefined;
      };
      remove_cpf_restriction: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      reopen_application: {
        Args: { p_application_id: string; p_reason: string };
        Returns: undefined;
      };
      reopen_reconciliation_review: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      reopen_store_fee: {
        Args: { p_fee_id: string; p_reason: string };
        Returns: undefined;
      };
      reply_support_ticket: {
        Args: { p_body: string; p_ticket_id: string };
        Returns: undefined;
      };
      reprocess_reconciliation_payment: {
        Args: {
          p_evidence: string;
          p_expected_outcome: string;
          p_id: string;
          p_reason: string;
        };
        Returns: string;
      };
      request_reconciliation_link: {
        Args: {
          p_evidence: string;
          p_id: string;
          p_kind: string;
          p_reason: string;
          p_target: string;
        };
        Returns: Json;
      };
      request_sale_cancellation: {
        Args: { p_kind: string; p_reason: string; p_sale_id: string };
        Returns: undefined;
      };
      reserve_marketing_material_replacement: {
        Args: { p_id: string; p_path: string };
        Returns: undefined;
      };
      reserve_installment_boleto: {
        Args: { p_installment_id: string };
        Returns: Json;
      };
      reserve_installment_bundle: {
        Args: { p_numbers: number[]; p_sale_id: string };
        Returns: Json;
      };
      reserve_installment_cancellation: {
        Args: { p_installment_id: string };
        Returns: Json;
      };
      reserve_installment_pix: {
        Args: { p_installment_id: string };
        Returns: Json;
      };
      reserve_entry_payment: { Args: { p_method: string; p_sale_id: string }; Returns: Json };
      reserve_customer_payment_proof: { Args: { p_sale_id: string; p_token: string }; Returns: Json };
      reserve_manual_writeoff_for_confirmation: {
        Args: { p_id: string; p_kind: string; p_paid_on: string; p_received_cents: number | null };
        Returns: Json;
      };
      reserve_sale_cancellation: {
        Args: { p_request_id?: string | null; p_sale_id: string };
        Returns: string;
      };
      reserve_sale_payoff: {
        Args: { p_amount_cents: number; p_sale_id: string };
        Returns: Json;
      };
      reserve_store_fee_charge: {
        Args: {
          p_expected_amount: number;
          p_id: string;
          p_previous_charge: string;
        };
        Returns: undefined;
      };
      reserve_store_signup_document_upload: {
        Args: { p_data?: Json; p_ip_hash?: string; p_object_path: string };
        Returns: string;
      };
      reset_user_mfa: { Args: { p_user_id: string }; Returns: number };
      resolve_operational_delivery: {
        Args: {
          p_id: string;
          p_note: string;
          p_outcome: string;
          p_updated_at: string;
        };
        Returns: undefined;
      };
      retry_failed_payouts: { Args: never; Returns: number };
      retry_notification_job: { Args: { p_job_id: string }; Returns: undefined };
      retry_store_payout: { Args: { p_payout_id: string }; Returns: undefined };
      return_store_signup_for_correction: {
        Args: { p_id: string; p_reason: string; p_token_hash: string };
        Returns: undefined;
      };
      reverse_installment_write_off: {
        Args: { p_installment_id: string; p_reason: string };
        Returns: undefined;
      };
      reverse_manual_agreement_payment: {
        Args: {
          p_id: string;
          p_paid_at: string;
          p_reason: string;
          p_version: number;
        };
        Returns: undefined;
      };
      reverse_manual_commission_mark: {
        Args: { p_id: string; p_paid_at: string; p_reason: string };
        Returns: undefined;
      };
      reverse_manual_entry_payment: {
        Args: { p_reason: string; p_sale_id: string };
        Returns: undefined;
      };
      reverse_manual_payment: {
        Args: { p_installment_id: string; p_reason: string };
        Returns: undefined;
      };
      reverse_stock_movement: {
        Args: { p_id: string; p_reason: string };
        Returns: number;
      };
      review_application: {
        Args: {
          p_action: string;
          p_application_id: string;
          p_approved_addon_rate_bps: number;
          p_approved_entry_cents: number;
          p_approved_installment_count: number;
          p_approved_sale_amount_cents: number;
          p_reason: string;
          p_requested_documents?: string[];
          p_valid_until: string;
        };
        Returns: undefined;
      };
      review_reconciliation_item: {
        Args: { p_kind: string; p_note: string; p_ref: string };
        Returns: undefined;
      };
      revoke_branch_access: {
        Args: { p_store_id: string; p_user_id: string };
        Returns: string;
      };
      revoke_cpf_preapproval: { Args: { p_id: string }; Returns: undefined };
      revoke_portal_links: { Args: { p_sale_id: string }; Returns: number };
      save_store_product: {
        Args: { p_product_id: string; p_values: Json; p_variants: Json };
        Returns: Json;
      };
      register_store_phone_unit: {
        Args: { p_imei_primary: string; p_imei_secondary?: string | null; p_product_id: string; p_variant_id: string | null };
        Returns: string;
      };
      set_application_phone_unit: {
        Args: { p_application_id: string; p_phone_unit_id: string | null };
        Returns: undefined;
      };
      revoke_store_signup_invite: {
        Args: { p_invite_id: string };
        Returns: undefined;
      };
      risk_concentration: {
        Args: never;
        Returns: {
          name: string;
          open_cents: number;
          share: number;
          store_id: string;
        }[];
      };
      sale_cancellation_preview: { Args: { p_sale_id: string }; Returns: Json };
      sales_cohort_report: {
        Args: { p_from: string };
        Returns: {
          cancelled: number;
          financed_cents: number;
          late_cents: number;
          late30_cents: number;
          month: string;
          paid_cents: number;
          sales: number;
          sold_cents: number;
        }[];
      };
      sales_since_summary: {
        Args: { p_since: string; p_store_id?: string };
        Returns: {
          amount_cents: number;
          sale_count: number;
        }[];
      };
      save_application_checklist: {
        Args: { p_application_id: string; p_items: string[] };
        Returns: undefined;
      };
      save_contract_template: { Args: { p_body: string }; Returns: number };
      complete_store_incomplete_customer: {
        Args: { p_document: string; p_id: string; p_phone: string };
        Returns: string;
      };
      save_customer_registration: {
        Args: { p_data: Json; p_id: string; p_store_id: string };
        Returns: string;
      };
      save_message_template: {
        Args: { p_body: string; p_key: string; p_subject: string };
        Returns: undefined;
      };
      save_operator_expense: {
        Args: {
          p_amount: number;
          p_category: string;
          p_description: string;
          p_id: string;
          p_month: string;
          p_status: string;
        };
        Returns: string;
      };
      save_operator_prospect: {
        Args: {
          p_contact: string;
          p_id: string;
          p_name: string;
          p_next: string;
          p_notes: string;
          p_owner: string;
          p_stage: string;
        };
        Returns: string;
      };
      schedule_overdue_reminders: { Args: { p_pix?: boolean }; Returns: number };
      set_agreement_max_discount: {
        Args: { p_bps: number };
        Returns: string;
      };
      set_agreement_offer_rules: {
        Args: {
          p_discount_bps: number;
          p_enabled: boolean;
          p_max_installments: number;
          p_max_overdue_days: number;
          p_min_part_cents: number;
        };
        Returns: undefined;
      };
      set_approval_validity: { Args: { p_days: number }; Returns: undefined };
      set_auto_approval: {
        Args: { p_enabled: boolean; p_max_cents: number; p_min_paid: number };
        Returns: string;
      };
      set_beneficiary_contact: {
        Args: {
          p_address: string;
          p_cnpj: string;
          p_email: string;
          p_legal_name: string;
          p_phone: string;
        };
        Returns: undefined;
      };
      set_bureau_bundles: {
        Args: { p_full: string[]; p_quick: string[] };
        Returns: undefined;
      };
      set_bureau_reuse_days: { Args: { p_days: number }; Returns: undefined };
      set_bureau_settings: {
        Args: {
          p_default_items: string[];
          p_markup_bps: number;
          p_store_enabled: boolean;
        };
        Returns: undefined;
      };
      set_bureau_settings_full: {
        Args: {
          p_default_items: string[];
          p_markup_bps: number;
          p_reuse_days: number;
          p_store_enabled: boolean;
        };
        Returns: undefined;
      };
      set_collection_policy: {
        Args: {
          p_late_fee_bps: number;
          p_late_interest_monthly_bps: number;
          p_overdue_reminder_days: number[];
          p_reminder_days_before: number;
        };
        Returns: string;
      };
      set_cpf_credit_limit: {
        Args: { p_cpf: string; p_limit_cents: number; p_reason: string };
        Returns: undefined;
      };
      cpf_credit_exposure: {
        Args: { p_application_id: string };
        Returns: { limit_cents: number; open_cents: number }[];
      };
      store_credit_portfolios: {
        Args: { p_store_ids: string[] };
        Returns: { store_id: string; limit_cents: number; open_cents: number }[];
      };
      set_store_credit_portfolio: {
        Args: { p_store_id: string; p_limit_cents: number | null };
        Returns: undefined;
      };
      set_default_addon_rate: {
        Args: { p_rate_bps: number };
        Returns: string;
      };
      set_default_payment_rates: {
        Args: {
          p_fortnightly_rate_bps: number;
          p_monthly_rate_bps: number;
          p_weekly_rate_bps: number;
        };
        Returns: string;
      };
      set_field_agent: {
        Args: {
          p_active: boolean;
          p_coordinator_id: string;
          p_full_name: string;
          p_kind: string;
          p_override_bps: number;
          p_phone: string;
          p_rate_bps: number;
          p_user_id: string;
        };
        Returns: undefined;
      };
      set_field_seller_rate: {
        Args: { p_coordinator_id: string; p_rate_bps: number };
        Returns: undefined;
      };
      set_installment_limits: {
        Args: { p_by_segment: Json; p_default: number };
        Returns: undefined;
      };
      set_member_display_name: {
        Args: { p_name: string; p_user_id: string };
        Returns: undefined;
      };
      set_operation_goal: { Args: { p_cents: number }; Returns: undefined };
      set_operator_access: {
        Args: { p_active: boolean; p_operator_role: string; p_user_id: string };
        Returns: undefined;
      };
      set_operator_alert_phones: {
        Args: { p_phones: string };
        Returns: undefined;
      };
      save_operator_whatsapp_sender: {
        Args: { p_instance_name: string; p_priority: number };
        Returns: undefined;
      };
      set_payout_batching: {
        Args: { p_enabled: boolean; p_min_cents: number };
        Returns: undefined;
      };
      set_platform_fees: {
        Args: {
          p_commission_rate_bps: number;
          p_effective_on?: string;
          p_monthly_fee_cents: number;
          p_setup_block_days: number;
          p_setup_fee_cents: number;
          p_trial_days: number;
        };
        Returns: string;
      };
      set_platform_notice: {
        Args: { p_text: string; p_until: string };
        Returns: undefined;
      };
      set_pre_application_extras: {
        Args: { p_id: string; p_source: string; p_visit: string };
        Returns: undefined;
      };
      bulk_store_pre_applications: { Args: { p_ids: string[]; p_action: string; p_user_id?: string }; Returns: number };
      set_pre_application_status: {
        Args: { p_id: string; p_status: string };
        Returns: undefined;
      };
      set_queue_pause: {
        Args: { p_message: string; p_minutes: number };
        Returns: undefined;
      };
      set_referral_settings: {
        Args: { p_benefit: string; p_enabled: boolean };
        Returns: undefined;
      };
      set_referral_status: {
        Args: { p_id: string; p_note: string; p_status: string };
        Returns: undefined;
      };
      set_requested_documents: {
        Args: { p_application_id: string; p_types: string[] };
        Returns: undefined;
      };
      set_response_target: { Args: { p_minutes: number }; Returns: undefined };
      set_service_hours: {
        Args: {
          p_days: number[];
          p_end: number;
          p_require_mfa: boolean;
          p_start: number;
        };
        Returns: undefined;
      };
      set_staff_visibility: {
        Args: { p_own_only: boolean };
        Returns: undefined;
      };
      set_store_active: {
        Args: { p_active: boolean; p_store_id: string };
        Returns: undefined;
      };
      set_store_credit_alert: { Args: { p_cents: number }; Returns: undefined };
      set_store_fees: {
        Args: {
          p_commission_rate_bps: number;
          p_monthly_fee_cents: number;
          p_store_id: string;
        };
        Returns: string;
      };
      set_store_fees_with_setup: {
        Args: {
          p_commission_rate_bps: number | null;
          p_monthly_fee_cents: number | null;
          p_setup_fee_cents: number | null;
          p_store_id: string;
        };
        Returns: string;
      };
      set_store_membership_active: {
        Args: { p_active: boolean; p_user_id: string };
        Returns: undefined;
      };
      set_store_notes: {
        Args: { p_notes: string; p_store_id: string };
        Returns: undefined;
      };
      set_store_notification_preference: {
        Args: { p_expected_store_id: string; p_kind: string; p_channel: string; p_enabled: boolean };
        Returns: boolean;
      };
      set_store_payout_destination: {
        Args: {
          p_destination: string;
          p_method: string;
          p_pix_key_type?: string;
          p_store_id: string;
        };
        Returns: undefined;
      };
      set_store_staff_active: {
        Args: { p_active: boolean; p_user_id: string };
        Returns: undefined;
      };
      set_store_staff_profile: {
        Args: { p_profile: string; p_user_id: string };
        Returns: undefined;
      };
      set_store_unblock: {
        Args: { p_reason: string; p_store_id: string; p_until: string };
        Returns: undefined;
      };
      set_store_logo: { Args: { p_path: string | null }; Returns: string | null };
      set_store_whatsapp: { Args: { p_whatsapp: string }; Returns: undefined };
      stale_installment_boletos: {
        Args: { p_environment: string; p_limit?: number };
        Returns: {
          operation_id: string;
          remote_id: string;
          result: Json;
        }[];
      };
      start_application_review: {
        Args: { p_application_id: string };
        Returns: undefined;
      };
      start_customer_contact_change: {
        Args: {
          p_actor: string;
          p_channel: string;
          p_code_hash: string;
          p_id: string;
          p_old_code_hash: string;
          p_recovery_token_hash: string;
          p_token: string;
          p_value: string;
        };
        Returns: Json;
      };
      start_customer_login: {
        Args: { p_code_hash: string; p_cpf: string };
        Returns: string;
      };
      start_customer_login_link: {
        Args: { p_cpf: string; p_token_hash: string };
        Returns: string;
      };
      start_customer_verification: {
        Args: {
          p_application_id: string;
          p_channel: string;
          p_code_hash: string;
          p_hint: string;
          p_user_id: string;
        };
        Returns: string;
      };
      start_operator_consultation:
        | {
            Args: { p_application_id: string; p_fresh?: boolean; p_items: string[] };
            Returns: string;
          }
        | {
            Args: { p_application_id: string; p_fresh?: boolean; p_items: string[]; p_request_nonce: string };
            Returns: string;
          };
      start_store_consultation:
        | {
            Args: {
              p_cep: string | null;
              p_consent: boolean;
              p_document: string;
              p_fresh?: boolean;
              p_items: string[];
            };
            Returns: string;
          }
        | {
            Args: {
              p_cep: string | null;
              p_consent: boolean;
              p_document: string;
              p_fresh?: boolean;
              p_items: string[];
              p_request_nonce: string;
            };
            Returns: string;
          };
      start_operator_free_consultation:
        | {
            Args: {
              p_cep: string | null;
              p_consent: boolean;
              p_document: string;
              p_fresh?: boolean;
              p_items: string[];
              p_purpose: string;
            };
            Returns: string;
          }
        | {
            Args: {
              p_cep: string | null;
              p_consent: boolean;
              p_document: string;
              p_fresh?: boolean;
              p_items: string[];
              p_purpose: string;
              p_request_nonce: string;
            };
            Returns: string;
          };
      store_add_aftersale_event: {
        Args: {
          p_kind: string;
          p_notes: string;
          p_request_key: string;
          p_sale_id: string;
          p_scheduled_on: string;
        };
        Returns: string;
      };
      store_aftersales_page: {
        Args: {
          p_aftersale?: string;
          p_deadline?: string;
          p_from?: string;
          p_id?: string;
          p_page?: number;
          p_page_size?: number;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      store_agenda_contact: {
        Args: {
          p_id: string;
          p_kind: string;
          p_next_on: string;
          p_request_key: string;
          p_result: string;
          p_version: string;
        };
        Returns: string;
      };
      store_agenda_contact_history: {
        Args: { p_id: string; p_kind: string; p_page?: number };
        Returns: Json;
      };
      store_agenda_export: {
        Args: { p_kind?: string; p_period?: string; p_query?: string };
        Returns: Json;
      };
      store_agenda_page: {
        Args: {
          p_kind?: string;
          p_page?: number;
          p_period?: string;
          p_query?: string;
        };
        Returns: Json;
      };
      store_benchmarks: { Args: never; Returns: Json };
      store_billing_block: { Args: { p_store_id?: string }; Returns: boolean };
      store_close_quotation: { Args: { p_id: string }; Returns: undefined };
      store_commercial_alerts: { Args: never; Returns: Json };
      store_convert_quotation: { Args: { p_id: string }; Returns: string };
      store_counter_accept_contract: {
        Args: { p_accepted: boolean; p_full_name: string; p_sale_id: string; p_sha256: string };
        Returns: string;
      };
      store_counter_accept_contract_with_evidence: {
        Args: {
          p_accepted: boolean;
          p_accepted_at: string;
          p_full_name: string;
          p_ip: string;
          p_pdf_path: string;
          p_pdf_sha256: string;
          p_sale_id: string;
          p_sha256: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      store_cpf_lookup: { Args: { p_cpf: string }; Returns: Json };
      store_cpf_preapproval: { Args: { p_cpf: string }; Returns: Json };
      store_customer_list: {
        Args: {
          p_filter?: string;
          p_min_spent_cents?: number;
          p_neighborhood?: string;
          p_page?: number;
          p_page_size?: number;
          p_query?: string;
          p_store_id: string;
          p_tag?: string;
        };
        Returns: {
          application_count: number;
          birth_date: string;
          city: string;
          cpf: string;
          created_at: string;
          full_name: string;
          id: string;
          is_late: boolean;
          last_at: string;
          last_status: string;
          neighborhood: string;
          phone: string;
          purchase_count: number;
          spent_cents: number;
          total_count: number;
        }[];
      };
      store_customer_tag: {
        Args: { p_action: string; p_customer_id: string; p_tag?: string };
        Returns: string[];
      };
      store_customer_neighborhoods: {
        Args: { p_store_id: string };
        Returns: {
          neighborhood: string;
        }[];
      };
      store_company_preapproval_list: {
        Args: never;
        Returns: {
          amount_cents: number;
          cnpj: string;
          id: string;
          name: string;
          phone: string | null;
          valid_until: string;
        }[];
      };
      store_preapproval_list: {
        Args: never;
        Returns: {
          amount_cents: number;
          customer_id: string;
          full_name: string;
          max_installments: number;
          phone: string;
          valid_until: string;
        }[];
      };
      store_customer_preapprovals: {
        Args: { p_customer_ids: string[] };
        Returns: {
          amount_cents: number;
          customer_id: string;
          max_installments: number;
          valid_until: string;
        }[];
      };
      store_daily_cash: {
        Args: { p_day: string; p_store_id: string };
        Returns: Json;
      };
      store_cash_register: {
        Args: { p_from: string; p_to: string; p_page: number; p_export: boolean };
        Returns: Json;
      };
      store_cash_register_record: {
        Args: {
          p_store: string;
          p_session: string | null;
          p_request_key: string;
          p_kind: string;
          p_amount_cents: number;
          p_reason: string | null;
          p_revision: number | null;
        };
        Returns: string;
      };
      store_finance_period: {
        Args: { p_from: string; p_to: string };
        Returns: {
          period: string;
          starts_on: string;
          ends_on: string;
          retail_cents: number;
          payout_cents: number | null;
          paid_cents: number;
          sales_cents: number;
        }[];
      };
      store_cash_forecast: { Args: { p_from: string; p_to: string }; Returns: Json };
      store_overdue_customers: {
        Args: { p_query?: string; p_min_days?: number | null; p_min_cents?: number | null; p_page?: number; p_export?: boolean };
        Returns: Json;
      };
      store_sales_report: { Args: { p_from: string; p_to: string; p_export: boolean }; Returns: Json };
      store_unit_goals: { Args: { p_month: string }; Returns: Json };
      store_feature_enabled: { Args: { p_key: string; p_store: string }; Returns: boolean };
      operator_set_feature_flag: {
        Args: { p_key: string; p_state: string; p_store_ids: string[]; p_expected_revision: number };
        Returns: boolean;
      };
      save_store_unit_goals: {
        Args: {
          p_store: string;
          p_month: string;
          p_sales_cents: number | null;
          p_approval_bps: number | null;
          p_expected_sales_cents: number | null;
          p_expected_approval_bps: number | null;
        };
        Returns: boolean;
      };
      store_create_retail_sale: {
        Args: {
          p_customer_name: string | null;
          p_customer_phone: string | null;
          p_items: Json;
          p_payment_method: string;
          p_request_key: string;
        };
        Returns: string;
      };
      store_create_retail_aftersale_case: {
        Args: { p_kind: string; p_request_key: string; p_sale_id: string; p_sale_item_id: string; p_summary: string };
        Returns: string;
      };
      store_update_retail_aftersale_case: {
        Args: { p_case_id: string; p_notes: string; p_request_key: string; p_status: string };
        Returns: string;
      };
      store_effective_fees: {
        Args: never;
        Returns: {
          commission_rate_bps: number;
          monthly_fee_cents: number;
        }[];
      };
      store_expected_payout: {
        Args: { p_store_id?: string };
        Returns: {
          expected_cents: number;
          next_due_on: string;
          open_installments: number;
        }[];
      };
      store_fee_block_warning: {
        Args: never;
        Returns: {
          amount_cents: number;
          block_on: string;
          charge_expires_at: string;
          fee_id: string;
          pix_copy_paste: string;
        }[];
      };
      store_fill_time: {
        Args: { p_store_id: string };
        Returns: {
          avg_minutes: number;
          form_count: number;
        }[];
      };
      store_home_summary: { Args: { p_store_id: string }; Returns: Json };
      store_insights: { Args: { p_days: number }; Returns: Json };
      store_approved_waiting_count: { Args: Record<PropertyKey, never>; Returns: number };
      store_interests_export: {
        Args: {
          p_from?: string;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      store_interests_list: { Args: never; Returns: Json };
      store_interests_page: {
        Args: {
          p_from?: string;
          p_id?: string;
          p_page?: number;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      store_member_access: {
        Args: { p_store_id: string };
        Returns: {
          email: string;
          invited_at: string;
          last_sign_in_at: string;
          user_id: string;
        }[];
      };
      store_member_emails: {
        Args: { p_store_id: string };
        Returns: {
          email: string;
          user_id: string;
        }[];
      };
      store_money_summary: {
        Args: { p_store_id: string };
        Returns: {
          open_cents: number;
          open_count: number;
          overdue_cents: number;
          paid_out_cents: number;
          sale_count: number;
          sold_cents: number;
          to_pay_cents: number;
        }[];
      };
      store_month_summary: {
        Args: { p_month: string; p_store_id: string };
        Returns: Json;
      };
      store_notification_preferences: {
        Args: never;
        Returns: { kind: string; channel: string }[];
      };
      store_notification_recipients: {
        Args: { p_store_id: string; p_kind: string; p_channel: string; p_user_ids: string[] };
        Returns: string[];
      };
      store_payout_by_customer: {
        Args: {
          p_from?: string;
          p_sale_ids?: string[];
          p_source?: string;
          p_statuses?: string[];
          p_store_id: string;
          p_to?: string;
        };
        Returns: {
          amount_cents: number;
          application_id: string;
          customer_name: string;
          filter_cents: number;
          filter_count: number;
          payout_count: number;
        }[];
      };
      store_payout_page: {
        Args: {
          p_export?: boolean;
          p_from?: string;
          p_page?: number;
          p_query?: string;
          p_source?: string;
          p_statuses?: string[];
          p_to?: string;
        };
        Returns: Json;
      };
      store_pending_actions: { Args: { p_store_id: string }; Returns: number };
      store_portfolio_health: { Args: { p_days: number }; Returns: Json };
      store_portfolio_history: { Args: never; Returns: Json };
      capture_store_portfolio_months: { Args: never; Returns: number };
      capture_operator_portfolio_months: { Args: never; Returns: number };
      maintain_product_event_partitions: { Args: never; Returns: number };
      capture_product_draft_abandonments: { Args: never; Returns: number };
      operator_product_usage: { Args: { p_from: string; p_to: string; p_store_id?: string | null }; Returns: Json };
      operator_portfolio_roll_rate: { Args: { p_store_id: string | null; p_segment: string | null }; Returns: Json };
      store_quotations_export: {
        Args: {
          p_from?: string;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      store_quotations_page: {
        Args: {
          p_from?: string;
          p_page?: number;
          p_query?: string;
          p_stage?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      store_receivables_calendar: {
        Args: never;
        Returns: {
          cents: number;
          items: number;
          late: boolean;
          month: string;
        }[];
      };
      store_repurchase_candidates: {
        Args: never;
        Returns: {
          customer_id: string;
          full_name: string;
          last_sale_at: string;
          open_cents: number;
          paid: number;
          phone: string;
          purchases: number;
          total: number;
        }[];
      };
      store_repurchase_invitation: { Args: { p_customer_id: string }; Returns: Json };
      store_repurchase_invitation_available: { Args: { p_customer_id: string }; Returns: boolean };
      store_repurchase_list: { Args: never; Returns: Json };
      store_mark_repurchase_contacted: { Args: { p_customer_id: string }; Returns: boolean };
      store_save_quotation: {
        Args: {
          p_amount_cents: number;
          p_customer_id: string;
          p_description: string;
          p_entry_cents: number;
          p_id: string;
          p_installment_count: number;
          p_interest_id?: string;
          p_next_contact_on: string;
          p_payment_frequency: string;
          p_request_key: string;
          p_stage: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      store_signup_invite_status: { Args: { p_token: string }; Returns: Json };
      store_signup_public_status: { Args: { p_token: string }; Returns: Json };
      store_reporting_team: {
        Args: { p_report: string };
        Returns: { user_id: string; name: string; email: string | null; active: boolean }[];
      };
      store_team_performance: {
        Args: { p_from: string; p_to: string };
        Returns: {
          applications: number;
          approved: number;
          email: string;
          rejected: number;
          role: string;
          sales: number;
          sales_cents: number;
          user_id: string;
        }[];
      };
      store_update_interest: {
        Args: { p_id: string; p_stage: string };
        Returns: boolean;
      };
      stores_health: {
        Args: { p_days: number };
        Returns: {
          approved: number;
          name: string;
          open_cents: number;
          overdue_before_ratio: number;
          overdue_cents: number;
          rejected: number;
          sales_before: number;
          sales_cents_before: number;
          sales_cents_now: number;
          sales_now: number;
          segment: string;
          store_id: string;
        }[];
      };
      release_ai_review_claim: {
        Args: { p_application_id: string; p_worker_id: string };
        Returns: undefined;
      };
      submit_application: {
        Args: { p_application_id: string; p_documents: Json };
        Returns: undefined;
      };
      statement_extraction_queue: {
        Args: { p_limit?: number };
        Returns: {
          additional_statement_months: string[];
          application_id: string;
          document_type: string;
          file_name: string;
          file_size_bytes: number;
          id: string;
          mime_type: string;
          object_path: string;
          statement_month: string | null;
          store_id: string;
        }[];
      };
      submit_field_pre_application: {
        Args: { p_data: Json; p_slug: string; p_token_hash: string };
        Returns: Json;
      };
      submit_pre_application: {
        Args: { p_data: Json; p_slug: string; p_token_hash: string };
        Returns: Json;
      };
      submit_store_signup: {
        Args: { p_data: Json; p_token: string };
        Returns: string;
      };
      submit_store_signup_public: {
        Args: { p_data: Json; p_reservation_id: string };
        Returns: string;
      };
      support_inbox_page: {
        Args: {
          p_filter?: string;
          p_page?: number;
          p_page_size?: number;
          p_query?: string;
          p_store_id?: string;
        };
        Returns: Json;
      };
      sync_bureau_items: { Args: { p_items: Json }; Returns: number };
      system_health: {
        Args: never;
        Returns: {
          check_key: string;
          item_count: number;
        }[];
      };
      transfer_application: {
        Args: { p_application_id: string; p_user_id: string };
        Returns: undefined;
      };
      owner_units_summary: {
        Args: { p_from: string; p_store?: string; p_to: string };
        Returns: {
          advances_completed_cents: number;
          advances_completed_count: number;
          advances_open_cents: number;
          advances_open_count: number;
          advances_review_count: number;
          applications_waiting: number;
          city: string;
          is_first: boolean;
          name: string;
          sales_cancelled_count: number;
          sales_cents: number;
          sales_count: number;
          state: string;
          store_id: string;
        }[];
      };
      revoke_unit_staff_access: {
        Args: { p_store_id: string; p_user_id: string };
        Returns: string;
      };
      set_unit_staff_profile: {
        Args: { p_profile: string; p_store_id: string; p_user_id: string };
        Returns: string;
      };
      unit_staff_scope: {
        Args: { p_store_id: string };
        Returns: { other_units: number; user_id: string }[];
      };
      unit_team_candidates: {
        Args: { p_store_id: string };
        Returns: { display_name: string; email: string; units: string; user_id: string }[];
      };
      unit_linked_access: {
        Args: { p_store_id: string };
        Returns: {
          active: boolean;
          display_name: string;
          email: string;
          last_sign_in_at: string;
          linked_at: string;
          role: string;
          staff_permissions: Json;
          staff_profile: string;
          user_id: string;
        }[];
      };
      update_customer_announcement: {
        Args: {
          p_body: string;
          p_id: string;
          p_title: string;
          p_visible_from: string;
          p_visible_until: string;
        };
        Returns: undefined;
      };
      update_customer_reference: {
        Args: {
          p_customer_id: string;
          p_id: string;
          p_name: string;
          p_phone: string;
          p_relation: string;
        };
        Returns: undefined;
      };
      update_store_announcement: {
        Args: {
          p_body: string;
          p_id: string;
          p_title: string;
          p_visible_from: string;
        };
        Returns: undefined;
      };
      update_store_contacts: { Args: { p_phone: string; p_email: string }; Returns: undefined };
      update_store_billing_profile: {
        Args: {
          p_address_complement: string;
          p_address_line: string;
          p_address_number: string;
          p_city: string;
          p_cnpj: string;
          p_email: string;
          p_legal_name: string;
          p_logo_path: string;
          p_neighborhood: string;
          p_phone: string;
          p_postal_code: string;
          p_state: string;
        };
        Returns: undefined;
      };
      update_store_registration: {
        Args: { p_data: Json; p_store_id: string };
        Returns: undefined;
      };
      upload_session_info: { Args: { p_token: string }; Returns: Json };
      user_recent_sessions: {
        Args: { p_user_id: string };
        Returns: {
          created_at: string;
          ip: string;
          refreshed_at: string;
          user_agent: string;
        }[];
      };
      verify_customer_login: {
        Args: {
          p_code_hash: string;
          p_cpf: string;
          p_token_hash: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      verify_customer_login_link: {
        Args: {
          p_link_hash: string;
          p_token_hash: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      propose_store_terms_publication: {
        Args: { p_version: string; p_effective_on: string; p_documents: Json };
        Returns: string;
      };
      publish_store_terms: { Args: { p_id: string }; Returns: undefined };
      store_terms_publication_ready: { Args: { p_id: string }; Returns: boolean };
      store_terms_release_sources: { Args: { p_id: string }; Returns: Json };
      stage_store_terms_release: { Args: { p_id: string; p_actor: string; p_units: Json }; Returns: undefined };
      store_terms_branch_sources: { Args: { p_id: string }; Returns: Json };
      store_payout_verification_required: { Args: never; Returns: boolean };
      store_onboarding_status: { Args: never; Returns: Json };
      operator_store_onboarding_status: { Args: { p_store_id: string }; Returns: Json };
      notify_idle_store_onboarding: { Args: never; Returns: number };
      support_response_deadline: { Args: { p_id: string }; Returns: string | null };
      store_network_comparison: { Args: { p_from: string; p_to: string; p_store: string | null }; Returns: Json };
      export_store_network: { Args: { p_from: string; p_to: string; p_store: string | null; p_format: string }; Returns: Json };
      install_store_terms_branch: { Args: { p_id: string; p_actor: string; p_unit: Json }; Returns: boolean };
      withdraw_store_terms_publication: { Args: { p_id: string }; Returns: undefined };
      store_terms_signing_context: { Args: never; Returns: Json };
      store_terms_matrix_history: {
        Args: never;
        Returns: {
          store_id: string;
          store_name: string;
          current_version: string | null;
          accepted_version: string | null;
          accepted_at: string | null;
          acceptance_id: string | null;
        }[];
      };
      export_store_terms_acceptances: { Args: { p_publication_id: string }; Returns: Json };
      store_terms_required: { Args: never; Returns: boolean };
      store_terms_upcoming_notice: { Args: never; Returns: Json };
      store_terms_notice_banner: { Args: never; Returns: Json };
      store_terms_closure_context: { Args: never; Returns: Json };
      request_store_terms_closure: { Args: { p_acceptance_id: string }; Returns: boolean };
      store_terms_closure_requests: {
        Args: { p_publication_id: string };
        Returns: { store_id: string; store_name: string; requested_at: string; reviewed_at: string | null }[];
      };
      review_store_terms_closure: { Args: { p_publication_id: string; p_store_id: string }; Returns: boolean };
      store_terms_closure_preview: { Args: { p_publication_id: string; p_store_id: string }; Returns: Json };
      store_access_terms_required: { Args: never; Returns: boolean };
      store_access_terms_context: { Args: never; Returns: Json };
      accept_store_access_terms: { Args: { p_document_id: string; p_rendered_sha256: string }; Returns: boolean };
      claim_store_terms_change_notice: { Args: { p_claim: string }; Returns: Json };
      finish_store_terms_change_notice: {
        Args: { p_offer: string; p_channel: string; p_claim: string; p_outcome: string };
        Returns: boolean;
      };
      store_commission_in_price_available: { Args: never; Returns: boolean };
      store_terms_evidence_for_pdf: { Args: { p_id: string }; Returns: Json };
      claim_store_terms_pdf_copy: { Args: { p_claim: string }; Returns: Json };
      save_store_terms_pdf_copy: { Args: { p_acceptance: string; p_claim: string; p_pdf_base64: string }; Returns: string | null };
      finish_store_terms_pdf_copy: { Args: { p_acceptance: string; p_claim: string; p_outcome: string }; Returns: boolean };
      reserve_store_terms_representation: { Args: { p_kind: string; p_extension: string }; Returns: Json };
      submit_store_terms_representation: { Args: { p_id: string }; Returns: undefined };
      access_store_terms_representation: { Args: { p_id: string }; Returns: string | null };
      review_store_terms_representation: { Args: { p_id: string; p_approve: boolean; p_note: string | null }; Returns: undefined };
      begin_store_terms_signing: {
        Args: { p_offer: string; p_actor: string; p_id: string; p_phone_hash: string; p_email_hash: string };
        Returns: Json;
      };
      finish_store_terms_signing: {
        Args: {
          p_offer: string;
          p_actor: string;
          p_id: string;
          p_phone_hash: string;
          p_email_hash: string;
          p_ip: string;
          p_user_agent: string;
          p_aal: string;
        };
        Returns: string;
      };
      verify_installment_cancellation: {
        Args: { p_reservation_id: string; p_charge_ids: string[] };
        Returns: undefined;
      };
      vintage_report: {
        Args: { p_store_id?: string };
        Returns: {
          financed_cents: number;
          late30_cents: number;
          late60_cents: number;
          late90_cents: number;
          month: string;
          paid_cents: number;
          sales: number;
        }[];
      };
      vintage_installment_defaults: {
        Args: { p_store_id: string | null; p_segment: string | null; p_agent_id: string | null };
        Returns: {
          month: string;
          sales: number;
          financed_cents: number;
          late30_cents: number;
          late60_cents: number;
          late90_cents: number;
          paid_cents: number;
          first_observed: number;
          first_late: number;
          first_unverified: number;
          second_observed: number;
          second_late: number;
          second_unverified: number;
        }[];
      };
      withdraw_agreement_proposal: {
        Args: { p_id: string; p_reason: string };
        Returns: undefined;
      };
      withdraw_sale_cancellation_request: {
        Args: { p_id: string };
        Returns: undefined;
      };
      write_off_installment: {
        Args: { p_installment_id: string; p_reason: string; p_request_id?: string };
        Returns: string;
      };
      write_off_summary: {
        Args: { p_from: string; p_to: string };
        Returns: {
          open_cents: number;
          recovered_cents: number;
          recovered_count: number;
          written_off_cents: number;
          written_off_count: number;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
