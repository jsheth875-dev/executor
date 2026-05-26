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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      banks: {
        Row: {
          active: boolean
          approval_days: number
          bank_type: string
          color: string
          created_at: string
          foreclosure_charges_pct: number
          hidden_charges: Json
          id: string
          insurance_required: boolean
          logo: string
          max_foir_pct: number
          max_tenure_years: number
          min_business_vintage_years: number
          min_salaried_vintage_years: number
          name: string
          perks: Json
          prepayment_charges_pct: number
          processing_fee_max: number
          processing_fee_min: number
          processing_fee_pct: number
          roi: number
          roi_tiers: Json
          roi_type: string
          short_name: string
          slug: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          approval_days?: number
          bank_type?: string
          color?: string
          created_at?: string
          foreclosure_charges_pct?: number
          hidden_charges?: Json
          id?: string
          insurance_required?: boolean
          logo?: string
          max_foir_pct?: number
          max_tenure_years?: number
          min_business_vintage_years?: number
          min_salaried_vintage_years?: number
          name: string
          perks?: Json
          prepayment_charges_pct?: number
          processing_fee_max?: number
          processing_fee_min?: number
          processing_fee_pct?: number
          roi: number
          roi_tiers?: Json
          roi_type?: string
          short_name: string
          slug: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          approval_days?: number
          bank_type?: string
          color?: string
          created_at?: string
          foreclosure_charges_pct?: number
          hidden_charges?: Json
          id?: string
          insurance_required?: boolean
          logo?: string
          max_foir_pct?: number
          max_tenure_years?: number
          min_business_vintage_years?: number
          min_salaried_vintage_years?: number
          name?: string
          perks?: Json
          prepayment_charges_pct?: number
          processing_fee_max?: number
          processing_fee_min?: number
          processing_fee_pct?: number
          roi?: number
          roi_tiers?: Json
          roi_type?: string
          short_name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      kyc_submissions: {
        Row: {
          aadhaar: string | null
          aadhaar_card_path: string | null
          bank_name: string | null
          bank_statement_path: string | null
          business_vintage_years: number | null
          cibil_report_path: string | null
          cibil_score: number | null
          completed_at: string | null
          created_at: string
          dob: string | null
          down_payment: number | null
          employment_type: string | null
          existing_emi: number | null
          extra_data: Json
          id: string
          kyc_address: string | null
          kyc_full_name: string | null
          monthly_income: number | null
          onboarding_step: number
          pan: string | null
          pan_card_path: string | null
          property_city: string | null
          property_type: string | null
          property_value: number | null
          salary_slip_path: string | null
          service_vintage_years: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          aadhaar?: string | null
          aadhaar_card_path?: string | null
          bank_name?: string | null
          bank_statement_path?: string | null
          business_vintage_years?: number | null
          cibil_report_path?: string | null
          cibil_score?: number | null
          completed_at?: string | null
          created_at?: string
          dob?: string | null
          down_payment?: number | null
          employment_type?: string | null
          existing_emi?: number | null
          extra_data?: Json
          id?: string
          kyc_address?: string | null
          kyc_full_name?: string | null
          monthly_income?: number | null
          onboarding_step?: number
          pan?: string | null
          pan_card_path?: string | null
          property_city?: string | null
          property_type?: string | null
          property_value?: number | null
          salary_slip_path?: string | null
          service_vintage_years?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          aadhaar?: string | null
          aadhaar_card_path?: string | null
          bank_name?: string | null
          bank_statement_path?: string | null
          business_vintage_years?: number | null
          cibil_report_path?: string | null
          cibil_score?: number | null
          completed_at?: string | null
          created_at?: string
          dob?: string | null
          down_payment?: number | null
          employment_type?: string | null
          existing_emi?: number | null
          extra_data?: Json
          id?: string
          kyc_address?: string | null
          kyc_full_name?: string | null
          monthly_income?: number | null
          onboarding_step?: number
          pan?: string | null
          pan_card_path?: string | null
          property_city?: string | null
          property_type?: string | null
          property_value?: number | null
          salary_slip_path?: string | null
          service_vintage_years?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      loan_applications: {
        Row: {
          application_number: string | null
          assigned_staff_id: string | null
          bank_id: string | null
          created_at: string
          emi: number | null
          id: string
          lead_created_at: string | null
          lead_number: string | null
          loan_amount: number
          notes: string | null
          status: Database["public"]["Enums"]["application_status"]
          tenure_years: number
          updated_at: string
          user_id: string
        }
        Insert: {
          application_number?: string | null
          assigned_staff_id?: string | null
          bank_id?: string | null
          created_at?: string
          emi?: number | null
          id?: string
          lead_created_at?: string | null
          lead_number?: string | null
          loan_amount: number
          notes?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          tenure_years: number
          updated_at?: string
          user_id: string
        }
        Update: {
          application_number?: string | null
          assigned_staff_id?: string | null
          bank_id?: string | null
          created_at?: string
          emi?: number | null
          id?: string
          lead_created_at?: string | null
          lead_number?: string | null
          loan_amount?: number
          notes?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          tenure_years?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loan_applications_assigned_staff_id_fkey"
            columns: ["assigned_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loan_applications_bank_id_fkey"
            columns: ["bank_id"]
            isOneToOne: false
            referencedRelation: "banks"
            referencedColumns: ["id"]
          },
        ]
      }
      my_loans: {
        Row: {
          bank_name: string
          created_at: string
          emi: number | null
          id: string
          loan_type: string
          outstanding_amount: number
          raw: Json
          roi: number | null
          source: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          bank_name: string
          created_at?: string
          emi?: number | null
          id?: string
          loan_type: string
          outstanding_amount?: number
          raw?: Json
          roi?: number | null
          source?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          bank_name?: string
          created_at?: string
          emi?: number | null
          id?: string
          loan_type?: string
          outstanding_amount?: number
          raw?: Json
          roi?: number | null
          source?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      onboarding_questions: {
        Row: {
          active: boolean
          created_at: string
          field_type: string
          help_text: string | null
          id: string
          is_builtin: boolean
          key: string
          label: string
          max_value: number | null
          min_value: number | null
          options: Json
          placeholder: string | null
          required: boolean
          sort_order: number
          step: number
          updated_at: string
          validation_regex: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          field_type?: string
          help_text?: string | null
          id?: string
          is_builtin?: boolean
          key: string
          label: string
          max_value?: number | null
          min_value?: number | null
          options?: Json
          placeholder?: string | null
          required?: boolean
          sort_order?: number
          step?: number
          updated_at?: string
          validation_regex?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          field_type?: string
          help_text?: string | null
          id?: string
          is_builtin?: boolean
          key?: string
          label?: string
          max_value?: number | null
          min_value?: number | null
          options?: Json
          placeholder?: string | null
          required?: boolean
          sort_order?: number
          step?: number
          updated_at?: string
          validation_regex?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          phone: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          phone?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          phone?: string | null
        }
        Relationships: []
      }
      staff: {
        Row: {
          active: boolean
          created_at: string
          designation: string
          id: string
          location: string
          mobile: string
          name: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          active?: boolean
          created_at?: string
          designation: string
          id?: string
          location: string
          mobile: string
          name: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          active?: boolean
          created_at?: string
          designation?: string
          id?: string
          location?: string
          mobile?: string
          name?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      generate_application_number: { Args: never; Returns: string }
      generate_lead_number: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_assigned_staff: { Args: { _app_id: string }; Returns: boolean }
      link_staff_to_user: {
        Args: { _email: string; _staff_id: string }
        Returns: string
      }
      reset_onboarding_questions_to_defaults: {
        Args: never
        Returns: undefined
      }
      staff_can_view_profile: {
        Args: { _profile_id: string }
        Returns: boolean
      }
      staff_email: { Args: { _user_id: string }; Returns: string }
    }
    Enums: {
      app_role: "admin" | "user"
      application_status:
        | "submitted"
        | "under_review"
        | "approved"
        | "rejected"
        | "disbursed"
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
  public: {
    Enums: {
      app_role: ["admin", "user"],
      application_status: [
        "submitted",
        "under_review",
        "approved",
        "rejected",
        "disbursed",
      ],
    },
  },
} as const
