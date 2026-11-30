import axios from 'axios';
import { isSessionEnded, notifyUnauthorized } from './authEvents';

const BASE_URL = process.env.REACT_APP_API_BASE_URL || '/api';

const axiosClient = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

const unwrap = (body) =>
  body && typeof body === 'object' && !Array.isArray(body) && 'data' in body ? body.data : body;

axiosClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshing = null;

const refreshAccessToken = async () => {
  const refreshToken = localStorage.getItem('refreshToken');
  if (!refreshToken) throw new Error('NO_REFRESH_TOKEN');
  const res = await axios.post(`${BASE_URL}/auth/refresh`, { refreshToken }, {
    headers: { 'Content-Type': 'application/json' },
  });
  const tokens = unwrap(res.data);
  localStorage.setItem('accessToken', tokens.accessToken);
  if (tokens.refreshToken) localStorage.setItem('refreshToken', tokens.refreshToken);
  if (tokens.expiresIn) {
    localStorage.setItem('accessTokenExpiresAt', String(Date.now() + tokens.expiresIn * 1000));
  }
  return tokens.accessToken;
};

const isExpiredAccessToken = (error) => error?.response?.data?.code === 'INVALID_ACCESS_TOKEN';

axiosClient.interceptors.response.use(
  (response) => {
    if (response.status === 204) return null;
    if (response.config?.responseType && response.config.responseType !== 'json') return response.data;
    return unwrap(response.data);
  },
  async (error) => {
    const original = error.config;

    if (original && !original._retried && isExpiredAccessToken(error) && localStorage.getItem('refreshToken')) {
      original._retried = true;
      try {
        refreshing = refreshing ?? refreshAccessToken().finally(() => { refreshing = null; });
        const token = await refreshing;
        original.headers = { ...(original.headers ?? {}), Authorization: `Bearer ${token}` };
        return axiosClient(original);
      } catch {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('accessTokenExpiresAt');
        notifyUnauthorized();
        return Promise.reject(error);
      }
    }

    if (isSessionEnded(error)) notifyUnauthorized();

    if (original?.skipErrorAlert) return Promise.reject(error);

    const errorData = error.response?.data;

    if (errorData) {
      switch (errorData.code) {
        case 'INVALID_INPUT':
          alert(`입력 오류: ${errorData.message}`);
          break;
        case 'RESOURCE_NOT_FOUND':
          alert('요청하신 데이터를 찾을 수 없습니다.');
          break;
        case 'INTERNAL_SERVER_ERROR':
          alert('서버에 문제가 발생했습니다. 잠시 후 다시 시도해주세요.');
          break;
        default:
          console.error('API Error:', errorData.message);
      }
    }

    return Promise.reject(error);
  }
);

export default axiosClient;
