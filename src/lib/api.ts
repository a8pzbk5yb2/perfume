import type { QueryClient } from "@tanstack/react-query";

// Client for the PowerBank PHP API. Auth lives in HttpOnly cookies set by the API;
// nothing sensitive is stored in the browser.
export type ApiFieldErrors = Record<string, string>;
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: ApiFieldErrors = {}) { super(message); }
}
type Envelope<T> = { success: true; data: T; meta?: Record<string, unknown> } | { success: false; error: { code: string; message: string; fields?: ApiFieldErrors } };

export const API_BASE = (import.meta.env["VITE_API_BASE_URL"] as string | undefined)?.replace(/\/$/, "") ?? "";
export const apiConfigured = () => API_BASE.length > 0;

let csrf: string | null = null;
async function ensureCsrf() {
  if (csrf) return csrf;
  const r = await request<{ csrfToken: string }>("GET", "/auth/csrf");
  return (csrf = r.csrfToken);
}
let refreshing: Promise<boolean> | null = null;
async function tryRefresh(path: string) {
  const admin = path.startsWith("/admin");
  refreshing ??= request("POST", admin ? "/admin/auth/refresh" : "/auth/refresh", undefined, false).then(() => true, () => false).finally(() => { refreshing = null; });
  return refreshing;
}

export async function request<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, retry = true): Promise<T> {
  if (!apiConfigured()) throw new ApiError(0, "not_configured", "The server address is not set yet.");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-CSRF-Token"] = await ensureCsrf();
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method, headers, credentials: "include", ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  } catch {
    throw new ApiError(0, "network", "Can't reach the server. Check your connection.");
  }
  const json = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (res.status === 401 && retry && !path.includes("/auth/") && (await tryRefresh(path))) return request<T>(method, path, body, false);
  if (res.status === 403 && json && !json.success && json.error.code === "csrf" && retry) { csrf = null; return request<T>(method, path, body, false); }
  if (!json) throw new ApiError(res.status, "bad_response", res.status === 429 ? "Server is blocking requests right now (Hostinger protection). Please try again shortly." : `Unexpected server response (${res.status}).`);
  if (!json.success) throw new ApiError(res.status, json.error.code, json.error.message, json.error.fields ?? {});
  return json.data;
}

async function uploadRequest<T>(path: string, formData: FormData, onProgress?: (pct: number) => void, retry = true): Promise<T> {
  if (!apiConfigured()) throw new ApiError(0, "not_configured", "The server address is not set yet.");
  if (typeof XMLHttpRequest === "undefined") throw new ApiError(0, "unsupported", "File upload requires a browser environment.");
  const token = await ensureCsrf();
  const { status, json } = await new Promise<{ status: number; json: Envelope<T> | null }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", API_BASE + path);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("X-CSRF-Token", token);
    xhr.upload.onprogress = ev => {
      if (ev.lengthComputable && ev.total > 0) onProgress?.(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
    };
    xhr.onload = () => {
      let parsed: Envelope<T> | null = null;
      try { parsed = JSON.parse(xhr.responseText) as Envelope<T>; } catch { parsed = null; }
      resolve({ status: xhr.status, json: parsed });
    };
    xhr.onerror = () => reject(new ApiError(0, "network", "Can't reach the server. Check your connection."));
    xhr.onabort = () => reject(new ApiError(0, "aborted", "Upload cancelled."));
    xhr.send(formData);
  });
  if (status === 401 && retry && (await tryRefresh(path))) return uploadRequest<T>(path, formData, onProgress, false);
  if (status === 403 && json && !json.success && json.error.code === "csrf" && retry) { csrf = null; return uploadRequest<T>(path, formData, onProgress, false); }
  if (!json) throw new ApiError(status, "bad_response", status === 429 ? "Server is blocking requests right now (Hostinger protection). Please try again shortly." : `Unexpected server response (${status}).`);
  if (!json.success) throw new ApiError(status, json.error.code, json.error.message, json.error.fields ?? {});
  onProgress?.(100);
  return json.data;
}

export const api = {
  get: <T,>(p: string) => request<T>("GET", p),
  post: <T,>(p: string, b?: unknown) => request<T>("POST", p, b ?? {}),
  put: <T,>(p: string, b?: unknown) => request<T>("PUT", p, b ?? {}),
  del: <T,>(p: string) => request<T>("DELETE", p),
  upload: <T,>(p: string, formData: FormData, onProgress?: (pct: number) => void) => uploadRequest<T>(p, formData, onProgress),
  adminUpdatePlanReferrals: (planId: string, body: ApiPlanReferralConfig) =>
    request<{ planReferral: ApiPlanReferralConfig & { planId: string; planName: string } }>("PUT", `/admin/plan-referrals/${planId}`, body),
};

export type ApiUser = { id: string; name: string; mobile: string; status: "active" | "inactive" | "blocked"; joined: string };
export type ApiPlanReferralConfig = { enabled: boolean; reward1: number; reward2: number; reward3: number };
export type ApiPlan = { id: string; name: string; icon: "zap" | "star" | "crown" | "gem"; imageUrl?: string | null; price: number; daily: number; duration: number; validity: string; description: string; status: "active" | "inactive"; sortOrder?: number; referralRewards?: ApiPlanReferralConfig };
export type ApiUploadedImage = { id: string; url: string; displayUrl: string; viewerUrl: string; deleteUrl: string; width: number; height: number; size: number };
export type ApiNotification = { id: string; title: string; body: string; audience: "all" | "user"; date: string; read: boolean };
export type ApiWallet = { depositBalance: number; withdrawableBalance: number; pendingWithdrawalBalance?: number; availableBalance: number; totalDeposited: number; totalEarned: number; totalWithdrawn: number };
export type ApiBankAccount = { id: string; bankName: string; accountNumber: string; accountName: string; ifsc: string; isDefault: boolean };
export type ApiDeposit = { id: string; amount: number; method: string; gatewayOrderNo: string | null; platformId: string | null; paymentLink: string | null; status: "pending" | "success" | "failed"; note?: string | null; date: string; paidAt: string | null };
export const WITHDRAWAL_STATUSES = ["PENDING_ADMIN_APPROVAL", "REJECTED", "APPROVED", "PROCESSING", "SUCCESS", "FAILED", "API_UNKNOWN"] as const;
export type WithdrawalStatus = typeof WITHDRAWAL_STATUSES[number];
export type WithdrawalSettings = { withdrawalsEnabled?: boolean; feeEnabled: boolean; feeBasisPoints: number; minimum: number; maximum: number };
export type WithdrawalQuote = { amountPaise: number; feeBasisPoints: number; feePaise: number; netPaise: number; amount: number; feePercent: number; feeAmount: number; netPayout: number };
export type WithdrawalTotals = { requests: number; requestedAmount: number; successfulBankPayouts: number; feesEarned: number; amountRefunded: number };
export type ApiWithdrawal = { id: string; amount: number; method: string; bankName: string; accountNumber: string; accountName: string; ifsc: string; status: WithdrawalStatus | "pending" | "processing" | "success" | "rejected" | "failed"; feePercent?: number; feeAmount?: number; netPayout?: number; earnedFee?: number; refundedAmount?: number; gatewayTransactionId?: string | null; completedAt?: string | null; note: string; date: string; reviewedAt: string | null };
export type WithdrawalDetail = { withdrawal: ApiWithdrawal; timeline: { status: string; description: string; date: string }[] };
export type ApiInvestment = { id: string; planId: string; planName: string; planIcon?: "zap" | "star" | "crown" | "gem"; planImageUrl?: string | null; amount: number; daily: number; duration: number; daysCredited: number; start: string; status: "active" | "completed"; canClaim?: boolean; nextClaimAt?: string | null };
export type ApiTransaction = { id: string; type: string; rawType: "deposit" | "withdrawal" | "investment" | "earning" | "task" | "referral" | "refund" | "admin_adjust" | "joining_bonus" | "gift_code"; bucket: "deposit" | "withdrawable"; direction: "credit" | "debit"; amount: number; balanceAfter: number; ref: string; status: "success" | "pending" | "processing" | "failed"; note: string | null; date: string };
export type ApiJoiningBonusResult = { credited: boolean; amount: number; txRef?: string };
export type ApiGiftCodeRedemption = { code: string; title: string; reward: number; txRef: string; redeemedAt: string | null };
export type ApiGiftCodeRedeemResult = ApiGiftCodeRedemption & { wallet: { depositBalance: number; withdrawableBalance: number; totalBalance: number } };
export type ApiDashboard = {
  user: ApiUser;
  wallet: ApiWallet;
  totalInvested: number;
  todayIncome?: number;
  teamIncome?: number;
  investments: ApiInvestment[];
  recentTransactions: ApiTransaction[];
  profile: { displayName: string; city: string; avatarUrl: string };
  settings: { notifyPush: boolean; notifySms: boolean; language: "en" | "hi" };
  inviteCode: string;
  referralCount: number;
  unreadNotifications: number;
  plans: ApiPlan[];
  recentNotifications: ApiNotification[];
  joiningBonusEligible?: boolean;
  hasDeposited?: boolean;
  communityGroupUrl?: string | null;
};
export type ReferralLevel = "B" | "C" | "D";
export type DownlineMember = { id: string; name: string; mobile: string; status: "active" | "inactive"; joined: string; invested: number; earned: number; reward: number };
export type ApiDownline = { members: Record<ReferralLevel, DownlineMember[]>; stats: Record<ReferralLevel, { total: number; active: number; inactive: number; invested: number; earned: number }> };
export type ApiUserPlanReferralSummary = {
  todayDate: string;
  todayEligibleReferrals: number;
  todayCompletedCycles: number;
  todayEarnings: number;
  totalEligibleReferrals: number;
  totalCompletedCycles: number;
  totalEarnings: number;
};
export type ApiUserPlanReferral = {
  planId: string;
  planName: string;
  planPrice: number;
  enabled: boolean;
  reward1: number;
  reward2: number;
  reward3: number;
  todayEligibleReferrals: number;
  todayCompletedCycles: number;
  currentCycleCount: number;
  nextPosition: 1 | 2 | 3;
  nextReward: number;
  todayEarnings: number;
  totalEligibleReferrals: number;
  totalCompletedCycles: number;
  totalEarnings: number;
};
export type ApiReferrals = { downline?: ApiDownline; inviteCode: string; invitedBy: { code: string; name: string } | null; bonusEarned: number; commissionEarned?: number; commissionByLevel?: { B: number; C: number; D: number }; membersByLevel?: { B: number; C: number; D: number }; teamIncome?: number; referrals: { id: string; name: string; status: string; reward: number; joined: string }[]; planReferralSummary?: ApiUserPlanReferralSummary; planReferrals?: ApiUserPlanReferral[] };
export type ApiAdmin = { id: number; username: string; name: string; role: "super_admin" | "admin" | "viewer" };
export type MissingCommissionUser = { id: string; name: string; mobile: string; total: number; byLevel: Record<ReferralLevel, number>; items: { from: string; fromId: string; level: ReferralLevel; days: number; amount: number }[] };
export type ApiMissingCommissions = { users: MissingCommissionUser[]; total: number };
export type ApiAdminUser = ApiUser & {
  lastLogin: string | null;
  displayName: string;
  city: string;
  inviteCode: string;
  balance: number;
  invitedWith?: string | null;
  referredBy?: string | null;
  referralCount?: number;
  wallet?: ApiWallet;
  transactions?: ApiTransaction[];
};
export type ApiAdminUsersPage = { items: ApiAdminUser[]; total: number; page: number; perPage: number; counts: { total: number; active: number; inactive: number; blocked: number } };
export type ApiAdminDeposit = ApiDeposit & { userId: string; userName: string };
export type ApiAdminDepositsPage = { items: ApiAdminDeposit[]; counts: { pending: number; success: number; failed: number } };
export type ApiAdminWithdrawal = ApiWithdrawal & { userId: string; userName: string };
export type ApiAdminWithdrawalsPage = { items: ApiAdminWithdrawal[]; counts: { pending: number; processing: number; success: number; rejected: number; failed: number } & Partial<Record<WithdrawalStatus, number>>; totals?: WithdrawalTotals; settings?: WithdrawalSettings; payoutReady?: boolean; payoutMessage?: string; page?: number; perPage?: number };
export type ApiAdminInvestmentDailyPoint = { m: string; count: number; value: number; cum: number };
export type ApiAdminInvestmentsPage = { items: (ApiInvestment & { userId: string; userName: string })[]; counts: { active: number; completed: number; totalAmount: number }; distribution: { name: string; value: number }[]; daily?: ApiAdminInvestmentDailyPoint[]; monthly: { m: string; count: number; value: number }[] };
export type ApiAdminTx = ApiTransaction & { userId: string; userName: string };
export type ApiAdminGiftCode = { id: string; code: string; title: string; reward: number; maxUses: number | null; uses: number; expiresAt: string | null; status: "active" | "paused"; createdAt: string | null };
export type ApiAdminPlanReferralRow = {
  planId: string;
  planName: string;
  planStatus: "active" | "inactive";
  planPrice: number;
  enabled: boolean;
  reward1: number;
  reward2: number;
  reward3: number;
  todayEligibleReferrals: number;
  todayCompletedCycles: number;
  todayEarnings: number;
  totalEligibleReferrals: number;
  totalCompletedCycles: number;
  totalEarnings: number;
};
export type ApiAdminPlanReferralAward = {
  id: string;
  planId: string;
  planName: string;
  referrerId: string;
  referrerName: string;
  referredId: string;
  referredName: string;
  investmentId: string;
  rewardDate: string;
  cycleNumber: number;
  positionInCycle: 1 | 2 | 3;
  rewardAmount: number;
  createdAt: string | null;
};
export type ApiAdminPlanReferralsDashboard = {
  todayDate: string;
  summary: {
    todayEligibleReferrals: number;
    todayCompletedCycles: number;
    todayRewardEarnings: number;
    totalEligibleReferrals: number;
    totalCompletedCycles: number;
    totalRewardEarnings: number;
    enabledPlansCount: number;
  };
  plans: ApiAdminPlanReferralRow[];
  recentAwards: ApiAdminPlanReferralAward[];
};
export type ApiAdminReferrals = {
  weekly?: { label: string; users: { id: string; name: string; invited: number; active: number; invested: number }[] };
  codes: { id: string; code: string; owner: string; ownerId: string | null; uses: number; maxUses: number | null; status: "active" | "disabled"; expiresAt: string | null }[];
  referrals: { userId: string; userName: string; code: string; referredBy: string; joined: string; status: string; reward?: number }[];
  topReferrers: { id: string; code: string; owner: string; uses: number }[];
  stats: { total: number; active: number; codes: number };
  planReferralRewards?: ApiAdminPlanReferralsDashboard;
};
export type ApiAdminNotification = { id: string; title: string; body: string; audience: "all" | "user"; targetUser: { id: string; name: string } | null; date: string; readCount: number };
export type ApiAdminOverview = {
  users: { total: number; active: number; inactive: number; blocked: number };
  referrals: number;
  activePlans: number;
  totalDeposited: number;
  totalWithdrawn: number;
  activeInvestments: number;
  pendingWithdrawals: number;
  withdrawalStatistics?: { counts: Partial<Record<WithdrawalStatus, number>>; totals: WithdrawalTotals };
  recentUsers: ApiUser[];
  recentLogs: { id: string; admin: string; action: string; targetType: string | null; targetId: string | null; date: string }[];
  recentTransactions: ApiAdminTx[];
  pendingRequests: ApiAdminWithdrawal[];
  revenueSeries: { m: string; v: number }[];
  userGrowthSeries: { m: string; v: number }[];
};
export type ApiAdminReport = { kind: "Users" | "Referrals" | "Deposits" | "Withdrawals" | "Investments" | "Transactions"; records: { date: string; label: string; amount: number }[]; byMonth: { m: string; v: number }[] };
export type ApiActivityLog = { id: string; admin: string; action: string; targetType: string | null; targetId: string | null; details: Record<string, unknown> | null; ip: string; date: string };
export type ApiAdminSecretSource = "database_encrypted" | "server_config" | "not_configured";
export type ApiAdminSecretMeta = { configured: boolean; source: ApiAdminSecretSource; masked: string };
export type ApiAdminSettingsResponse = {
  settings: Record<string, string>;
  secrets?: Partial<Record<"mxpay_api_key" | "mxpay_webhook_token" | "sms_api_key", ApiAdminSecretMeta>>;
};
export type ApiPublicSupport = {
  whatsapp: string;
  whatsappUrl: string | null;
  telegram: string;
  telegramUrl: string | null;
  supportContact: string;
  pdfUrl?: string | null;
};

export const errMessage = (e: unknown, fallback = "Something went wrong. Please try again.") => (e instanceof ApiError ? e.message : fallback);

const MONEY_KEYS = ["me-wallet", "me-dashboard", "me-investments", "me-transactions", "me-deposits", "me-withdrawals", "me-gift-codes", "me-referrals"];
export function invalidateMoneyQueries(qc: QueryClient) {
  for (const key of MONEY_KEYS) void qc.invalidateQueries({ queryKey: [key] });
}
export function resetUserSessionQueries(qc: QueryClient) {
  qc.removeQueries({ predicate: q => String(q.queryKey[0] ?? "").startsWith("me-") });
  invalidateMoneyQueries(qc);
}

const ADMIN_MONEY_KEYS = ["admin-overview", "admin-withdrawals", "admin-deposits", "admin-investments", "admin-transactions", "admin-gift-codes", "admin-reports", "admin-users", "admin-user"];
export function invalidateAdminMoneyQueries(qc: QueryClient) {
  for (const key of ADMIN_MONEY_KEYS) void qc.invalidateQueries({ queryKey: [key] });
}

const PLAN_REFERRAL_KEYS = ["admin-referrals", "admin-plans", "plans", "me-referrals"];
export function invalidatePlanReferralQueries(qc: QueryClient) {
  for (const key of PLAN_REFERRAL_KEYS) void qc.invalidateQueries({ queryKey: [key] });
}
