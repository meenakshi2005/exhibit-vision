import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://api.exhibitnow.world').replace(/\/+$/, '');
const SESSION_KEY = 'exhibitvision.session';

export function getApiUrl(): string {
  return API_URL;
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export function apiAssetUrl(path: string): string {
  return /^https?:\/\//i.test(path) ? path : `${API_URL}/${path.replace(/^\/+/, '')}`;
}

export type UserRole = 'admin' | 'superadmin' | 'customer' | 'brand_owner' | string;
export type CameraType = 'ENTRY' | 'EXIT';
export type CameraStatus = 'ONLINE' | 'OFFLINE' | 'ERROR';

export function isStallOwnerRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase().trim();
  return (
    normalized === 'admin' ||
    normalized === 'brand_owner' ||
    normalized === 'stall_owner' ||
    normalized === 'owner' ||
    normalized.includes('owner') ||
    normalized.includes('admin')
  ) && normalized !== 'superadmin';
}

export interface Session {
  access_token: string;
  token_type?: string;
  role: UserRole;
  shop_id?: number | null;
  brand_id?: number | null;
  email: string;
  full_name: string;
  user_id?: number | null;
  profile_photo?: string | null;
}

export interface Shop {
  id: number;
  name: string;
  stall_code: string;
  floor_zone: string;
  description?: string | null;
  current_occupancy: number;
  max_capacity: number;
  unique_visitors_count?: number;
}

export interface ShopWithDetails extends Shop {
  total_entries: number;
  total_exits: number;
  created_at: string;
  updated_at: string;
  cameras: Camera[];
  owners: { id: number; email: string; full_name: string }[];
}

export interface ShopCreate {
  name: string;
  stall_code: string;
  description?: string | null;
  floor_zone?: string;
  max_capacity?: number;
  auto_create_cameras?: boolean;
}

export interface ShopUpdate {
  name?: string | null;
  stall_code?: string | null;
  description?: string | null;
  floor_zone?: string | null;
  max_capacity?: number | null;
}

export type ExhibitionStatus = 'DRAFT' | 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';

export interface Exhibition {
  id: number;
  exhibition_id: string;
  name: string;
  venue_id: number;
  venue_name?: string | null;
  theme?: string | null;
  description?: string | null;
  start_date: string;
  end_date: string;
  status: ExhibitionStatus;
  banner_url?: string | null;
  expected_visitors?: number | null;
  is_active: boolean;
  total_stalls?: number | null;
  total_footfall?: number | null;
  unique_visitors?: number | null;
  current_occupancy?: number | null;
  created_at: string;
  updated_at: string;
}

export interface Venue {
  id: number;
  venue_code: string;
  name: string;
  address?: string | null;
  city: string;
  state?: string | null;
  country: string;
  total_area_sqft?: number | null;
  contact_person?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Hall {
  id: number;
  venue_id: number;
  hall_code: string;
  name: string;
  floor_number: number;
  dimensions?: string | null;
  max_capacity: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MasterStall {
  id: number;
  stall_code: string;
  name: string;
  hall_id?: number | null;
  floor_zone: string;
  dimensions?: string | null;
  max_capacity: number;
  is_active: boolean;
  current_occupancy: number;
  total_entries: number;
  total_exits: number;
  unique_visitors_count: number;
  current_brand_name?: string | null;
  current_brand_id?: number | null;
  created_at: string;
  updated_at: string;
}

export interface Brand {
  id: number;
  brand_code: string;
  name: string;
  logo_url?: string | null;
  industry?: string | null;
  website?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  description?: string | null;
  is_active: boolean;
  total_allocations?: number | null;
  created_at: string;
  updated_at: string;
}

export interface Exhibitor {
  id: number;
  exhibitor_code: string;
  company_name: string;
  contact_person?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface StallAssignment {
  id: number;
  stall_id: number;
  exhibition_id: number;
  brand_id?: number | null;
  exhibitor_id?: number | null;
  assigned_admin_user_id?: number | null;
  stall_display_name?: string | null;
  valid_from: string;
  valid_to?: string | null;
  is_active: boolean;
  notes?: string | null;
  stall_code?: string | null;
  stall_name?: string | null;
  brand_name?: string | null;
  brand_code?: string | null;
  exhibitor_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  shop_id: number | null;
  profile_photo?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserCreate {
  email: string;
  full_name: string;
  password: string;
  role?: UserRole;
  is_active?: boolean;
  shop_id?: number | null;
  profile_photo?: string | null;
}

export interface UserUpdate {
  email?: string | null;
  full_name?: string | null;
  password?: string | null;
  role?: UserRole | null;
  is_active?: boolean | null;
  shop_id?: number | null;
  profile_photo?: string | null;
}

export interface CustomerUpdate {
  email?: string;
  full_name?: string;
  password?: string;
  is_active?: boolean;
  profile_photo?: string | null;
}

export interface SaveBrandCard {
  notes?: string | null;
  saved_source?: string;
}

export interface SavedBrandNotesUpdate {
  notes: string | null;
}

export interface HourlyTrafficPoint {
  hour: string;
  entries: number;
  exits: number;
  net: number;
}

export interface Camera {
  id: number;
  shop_id: number;
  name: string;
  camera_type: CameraType;
  status: CameraStatus;
  device_uid?: string | null;
  token: string;
  ip_address?: string | null;
  last_seen?: string | null;
  last_frame_path?: string | null;
  created_at: string;
}

export interface CameraCreate {
  name: string;
  camera_type: CameraType;
  shop_id: number;
  device_uid?: string | null;
}

export interface CameraUpdate {
  name?: string | null;
  camera_type?: CameraType | null;
  device_uid?: string | null;
  status?: CameraStatus | null;
}

export interface CameraConfig {
  camera_id: number;
  camera_name: string;
  camera_type: CameraType;
  token: string;
  upload_url: string;
  suggested_esp32_snippet: string;
}

export interface GalleryImage {
  filename: string;
  url: string;
  mtime: number;
  time_str: string;
  size_kb: number;
  role: string;
}

export interface HealthStatus {
  status: string;
  app: string;
  version: string;
}

export interface CountEvent {
  id: number;
  shop_id: number;
  camera_id: number;
  event_type: CameraType;
  count_delta: number;
  person_count: number;
  confidence?: number | null;
  snapshot_path?: string | null;
  timestamp: string;
}

export interface VenueAnalytics {
  total_shops: number;
  total_cameras: number;
  online_cameras: number;
  offline_cameras: number;
  total_venue_entries_today: number;
  total_venue_exits_today: number;
  current_venue_occupancy: number;
  total_unique_visitors_today?: number;
  busiest_shops: {
    shop_id: number;
    stall_code: string;
    name: string;
    total_entries: number;
    current_occupancy: number;
    capacity_percentage: number;
  }[];
  hourly_venue_traffic: HourlyTrafficPoint[];
}

export interface ShopAnalytics {
  shop_id: number;
  stall_code: string;
  name: string;
  floor_zone: string;
  max_capacity: number;
  current_occupancy: number;
  capacity_percentage: number;
  total_entries_today: number;
  total_exits_today: number;
  unique_visitors_count?: number;
  peak_hour: string | null;
  estimated_dwell_minutes: number | null;
  hourly_traffic: HourlyTrafficPoint[];
  cameras: Camera[];
  recent_events: CountEvent[];
}

export async function request<T>(
  path: string,
  token?: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  const body = await response.text();
  let payload: unknown = body;
  if (body) {
    try {
      payload = JSON.parse(body);
    } catch {
      payload = body;
    }
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    if (typeof payload === 'string' && payload) {
      message = payload;
    } else if (typeof payload === 'object' && payload !== null && 'detail' in payload) {
      const detail = payload.detail;
      if (typeof detail === 'string') {
        message = detail;
      } else if (Array.isArray(detail)) {
        message = detail.map((item) => {
          if (typeof item === 'object' && item !== null && 'msg' in item && typeof item.msg === 'string') {
            return item.msg;
          }
          return 'Invalid request';
        }).join('\n');
      }
    }
    throw new ApiError(message, response.status);
  }

  return payload as T;
}

export async function readSession(): Promise<Session | null> {
  const stored = Platform.OS === 'web'
    ? localStorage.getItem(SESSION_KEY)
    : await SecureStore.getItemAsync(SESSION_KEY);
  if (!stored) return null;
  return JSON.parse(stored) as Session;
}

export async function writeSession(session: Session): Promise<void> {
  const stored = JSON.stringify(session);
  if (Platform.OS === 'web') {
    localStorage.setItem(SESSION_KEY, stored);
  } else {
    await SecureStore.setItemAsync(SESSION_KEY, stored);
  }
}

export async function clearSession(): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(SESSION_KEY);
  } else {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  }
}
