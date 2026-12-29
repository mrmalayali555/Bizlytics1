import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, API_BASE_URL, extractApiErrorMessage, getAuthToken, setAuthToken } from './client';
import type {
  ActionRespondRequest,
  AdvisorAskRequest,
  ColumnMappingRequest,
  ConsentRequest,
  DatasetUploadResponse,
  ForecastHorizon,
  InventoryFilter,
  LoginRequest,
  OverviewPeriod,
} from '@contracts/types';

export const queryKeys = {
  me: ['me'] as const,
  qualityReport: (id: string) => ['dataset-quality', id] as const,
  overview: (period: OverviewPeriod) => ['overview-summary', period] as const,
  inventory: (params: { filter?: InventoryFilter; category?: string; search?: string; page?: number; limit?: number }) =>
    ['inventory-overview', params] as const,
  demandForecast: (horizon: ForecastHorizon, category: string) => ['forecast-demand', horizon, category] as const,
  productForecast: (productId: string, horizon: ForecastHorizon) => ['forecast-product', productId, horizon] as const,
  customers: ['customers-intelligence'] as const,
  profit: (period: OverviewPeriod) => ['profit-intelligence', period] as const,
  advisorRecommendations: ['advisor-recommendations'] as const,
  advisorProviders: ['advisor-providers'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    enabled: Boolean(getAuthToken()),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/me');
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Unable to load store profile'));
      return data;
    },
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: LoginRequest) => {
      const { data, error } = await apiClient.POST('/auth/login', { body });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Login failed'));
      setAuthToken(data.access_token);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useRecordConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: ConsentRequest) => {
      const { data, error } = await apiClient.POST('/consent', { body });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Could not record consent'));
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useDeleteData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await apiClient.DELETE('/data');
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Could not erase data'));
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries();
    },
  });
}

export function useUploadDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { file?: File; use_demo?: boolean }): Promise<DatasetUploadResponse> => {
      if (payload.file) {
        const formData = new FormData();
        formData.append('file', payload.file);
        const token = getAuthToken();
        const res = await fetch(`${API_BASE_URL}/datasets/upload`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: formData,
        });
        if (!res.ok) throw new Error('Failed to upload CSV/Excel file');
        return (await res.json()) as DatasetUploadResponse;
      }
      const { data, error } = await apiClient.POST('/datasets/upload', { body: { use_demo: true } });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load demo data'));
      return data as DatasetUploadResponse;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useQualityReport(datasetId: string | null) {
  return useQuery({
    queryKey: queryKeys.qualityReport(datasetId || ''),
    enabled: Boolean(datasetId),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/datasets/{id}/quality-report', {
        params: { path: { id: datasetId! } },
      });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Unable to load quality report'));
      return data;
    },
  });
}

export function useSubmitColumnMapping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ datasetId, body }: { datasetId: string; body: ColumnMappingRequest }) => {
      const { data, error } = await apiClient.POST('/datasets/{id}/column-mapping', {
        params: { path: { id: datasetId } },
        body,
      });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Column mapping failed'));
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries();
    },
  });
}

export function useOverviewSummary(period: OverviewPeriod) {
  return useQuery({
    queryKey: queryKeys.overview(period),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/overview/summary', { params: { query: { period } } });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load business overview'));
      return data;
    },
  });
}

export function useInventoryOverview(params: {
  filter?: InventoryFilter;
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}) {
  return useQuery({
    queryKey: queryKeys.inventory(params),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/inventory/overview', { params: { query: params } });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load inventory'));
      return data;
    },
  });
}

export function useDemandForecast(horizon: ForecastHorizon, category: string) {
  return useQuery({
    queryKey: queryKeys.demandForecast(horizon, category),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/forecast/demand', {
        params: { query: { horizon, category } },
      });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load demand forecast'));
      return data;
    },
  });
}

export function useProductForecast(productId: string, horizon: ForecastHorizon) {
  return useQuery({
    queryKey: queryKeys.productForecast(productId, horizon),
    enabled: Boolean(productId),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/forecast/product/{productId}', {
        params: { path: { productId }, query: { horizon } },
      });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load product forecast'));
      return data;
    },
  });
}

export function useCustomerIntelligence() {
  return useQuery({
    queryKey: queryKeys.customers,
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/customers/intelligence');
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load customer intelligence'));
      return data;
    },
  });
}

export function useProfitIntelligence(period: OverviewPeriod) {
  return useQuery({
    queryKey: queryKeys.profit(period),
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/profit/intelligence', { params: { query: { period } } });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load profit intelligence'));
      return data;
    },
  });
}

export function useAdvisorProviders() {
  return useQuery({
    queryKey: queryKeys.advisorProviders,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/advisor/providers');
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load AI providers'));
      return data;
    },
  });
}

export function useAdvisorRecommendations() {
  return useQuery({
    queryKey: queryKeys.advisorRecommendations,
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/advisor/recommendations');
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to load AI advisor recommendations'));
      return data;
    },
  });
}

export function useAskAdvisor() {
  return useMutation({
    mutationFn: async (body: AdvisorAskRequest) => {
      const { data, error } = await apiClient.POST('/advisor/ask', { body });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'AI Business Advisor could not answer'));
      return data;
    },
  });
}

export function useRespondAdvisorAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ actionId, body }: { actionId: string; body: ActionRespondRequest }) => {
      const { data, error } = await apiClient.POST('/advisor/actions/{id}/respond', {
        params: { path: { id: actionId } },
        body,
      });
      if (error || !data) throw new Error(extractApiErrorMessage(error, 'Failed to save business decision'));
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.advisorRecommendations });
    },
  });
}
