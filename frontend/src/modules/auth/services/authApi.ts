import axios from 'axios';
import { apiClient } from '../../../lib/axios';
import type {
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  AuthSuccessData,
  LoginPayload,
  RegisterPayload,
  SafeUser,
} from '../types/auth.types';

export const authApi = {
  async register(payload: RegisterPayload): Promise<AuthSuccessData> {
    const response = await apiClient.post<ApiSuccessEnvelope<AuthSuccessData>>(
      '/auth/register',
      payload,
    );
    return response.data.data;
  },

  async login(payload: LoginPayload): Promise<AuthSuccessData> {
    const response = await apiClient.post<ApiSuccessEnvelope<AuthSuccessData>>(
      '/auth/login',
      payload,
    );
    return response.data.data;
  },

  async refresh(): Promise<AuthSuccessData> {
    const response = await apiClient.post<ApiSuccessEnvelope<AuthSuccessData>>('/auth/refresh');
    return response.data.data;
  },

  async logout(): Promise<void> {
    await apiClient.post('/auth/logout');
  },

  async logoutAll(): Promise<void> {
    await apiClient.post('/auth/logout-all');
  },

  async getMe(): Promise<SafeUser> {
    const response = await apiClient.get<ApiSuccessEnvelope<{ user: SafeUser }>>('/auth/me');
    return response.data.data.user;
  },
};

export function extractApiErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError<ApiErrorEnvelope>(err)) {
    const message = err.response?.data?.error?.message;
    if (message) return message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
