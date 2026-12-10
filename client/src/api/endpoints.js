/**
 * One function per API endpoint, so pages never build URLs by hand.
 * Shapes mirror the server responses documented in /server/src/routes.
 */
import { request, download } from './client';

export const authApi = {
  login: (email, password) => request('POST', '/auth/login', { body: { email, password } }),
  me: () => request('GET', '/auth/me'),
};

export const openingsApi = {
  list: ({ includeArchived } = {}) =>
    request('GET', '/openings', { query: { includeArchived: includeArchived ? 'true' : undefined } }),
  get: (id) => request('GET', `/openings/${id}`),
  create: (data) => request('POST', '/openings', { body: data }),
  update: (id, data) => request('PATCH', `/openings/${id}`, { body: data }),
  archive: (id) => request('PATCH', `/openings/${id}/archive`),
  restore: (id) => request('PATCH', `/openings/${id}/restore`),
};

export const applicationsApi = {
  /** query: search, jobOpeningId, stage, source, sortBy, sortOrder, page, limit, includeArchived */
  list: (query) => request('GET', '/applications', { query }),
  sources: () => request('GET', '/applications/meta/sources'),
  get: (id) => request('GET', `/applications/${id}`),
  create: (data) => request('POST', '/applications', { body: data }),
  update: (id, data) => request('PATCH', `/applications/${id}`, { body: data }),

  advance: (id, toStage) => request('POST', `/applications/${id}/advance`, { body: toStage ? { toStage } : {} }),
  reject: (id, comment) => request('POST', `/applications/${id}/reject`, { body: comment ? { comment } : {} }),
  reinstate: (id) => request('POST', `/applications/${id}/reinstate`, { body: {} }),
  addFeedback: (id, comment, rating) =>
    request('POST', `/applications/${id}/feedback`, { body: { comment, ...(rating ? { rating } : {}) } }),

  assignInterviewers: (id, interviewerIds) =>
    request('POST', `/applications/${id}/interviewers`, { body: { interviewerIds } }),
  unassignInterviewer: (id, interviewerId) => request('DELETE', `/applications/${id}/interviewers/${interviewerId}`),

  bulk: (action, applicationIds, comment) =>
    request('POST', '/applications/bulk', { body: { action, applicationIds, ...(comment ? { comment } : {}) } }),
  exportCsv: () => download('/applications/export/csv', 'pipeline-snapshot.csv'),
};

export const usersApi = {
  interviewers: () => request('GET', '/users/interviewers'),
};

export const dashboardApi = {
  get: () => request('GET', '/dashboard'),
};

export const alertsApi = {
  list: () => request('GET', '/alerts'),
  dismiss: (applicationId) => request('POST', `/alerts/${applicationId}/dismiss`),
};
