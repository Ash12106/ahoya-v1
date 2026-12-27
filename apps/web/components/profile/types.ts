export type Profile = {
  username: string | null;
  display_name: string;
  bio: string;
  date_of_birth: string | null;
  cover_alt_text: string;
  contact_email: string | null;
  phone_number: string | null;
  updated_at: string | null;
  avatar_media_present: boolean;
  cover_media_present: boolean;
};

export type ProfileResponse = {
  profile: Profile | null;
  pending_display_name?: string | null;
  contact_email_changes_remaining: number;
  date_of_birth_collection_enabled: boolean;
  minimum_age_years: number;
  date_of_birth_consent_notice: string | null;
  date_of_birth_consent_notice_version: string | null;
  terms_of_service_notice_version: string;
  privacy_notice_version: string;
  terms_accepted: boolean;
  privacy_accepted: boolean;
};
