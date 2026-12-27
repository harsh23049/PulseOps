import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import {
  coordinateTokenRefresh,
  getRefreshGeneration,
  getAccessToken,
  setAccessToken,
} from './authRefreshCoordinator';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _refreshGeneration?: number;
}

const AUTH_SKIP_REFRESH_PATHS = [
  '/auth/refresh',
  '/auth/login',
  '/auth/register',
  '/auth/logout',
  '/auth/logout-all',
];

let onAuthFailureHandler: (() => void) | null = null;

export function registerAuthFailureHandler(handler: (() => void) | null): void {
  onAuthFailureHandler = handler;
}

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api/v1',
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const requestUrl = config.url ?? '';
  if (requestUrl.endsWith('/auth/refresh')) {
    return config;
  }

  // A different tab may refresh while this request is still in flight.
  (config as RetryableRequestConfig)._refreshGeneration = getRefreshGeneration();
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;

    if (!originalRequest || error.response?.status !== 401) {
      return Promise.reject(error);
    }

    const requestUrl = originalRequest.url ?? '';
    const isAuthEndpoint = AUTH_SKIP_REFRESH_PATHS.some((path) => requestUrl.endsWith(path));

    if (isAuthEndpoint || originalRequest._retry) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    const result = await coordinateTokenRefresh(async () => {
      const response = await apiClient.post<{
        success: boolean;
        data: { accessToken: string };
      }>('/auth/refresh');
      return response.data.data.accessToken;
    }, originalRequest._refreshGeneration);

    if (result.status === 'terminal_failure') {
      setAccessToken(null, false);
      onAuthFailureHandler?.();
      return Promise.reject(error);
    }

    if (result.status === 'transient_failure') {
      return Promise.reject(error);
    }

    originalRequest.headers.Authorization = `Bearer ${result.accessToken}`;
    return apiClient(originalRequest);
  },
);
