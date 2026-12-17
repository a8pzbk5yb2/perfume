import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpFromLine,
  Bell,
  CalendarCheck,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  FileDown,
  Gift,
  KeyRound,
  Landmark,
  LogOut,
  Settings,
  Smartphone,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvatarUploadDialog } from "@/components/pb/avatar-upload-dialog";
import { MobileShell, meta } from "@/components/pb/shell";
import { BankAccountsManager } from "@/components/panel/bank-accounts";
import { ApiError, api, apiConfigured, type ApiBankAccount, type ApiDashboard, type ApiTransaction, type ApiWallet } from "@/lib/api";
import { avatarImgClass, resolveAvatarSrc } from "@/lib/avatar";
import { inr, user } from "@/lib/demo-data";
import { useDemo } from "@/lib/demo-store";
import { useGoBack } from "@/lib/navigation";
import { usePublicPdfUrl } from "@/lib/public-pdf";

export const Route = createFileRoute("/me")({
  head: () => meta("Profile", "Your Fruitgo profile, wallet stats and account settings."),
  component: Me,
});

function GoldCrownSticker() {
  return (
    <svg
      viewBox="0 0 48 38"
      aria-hidden="true"
      className="pointer-events-none absolute -right-2.5 -top-3 z-20 h-9 w-11 rotate-[22deg] drop-shadow-[0_3px_6px_rgba(175,95,0,0.5)]"
    >
      <defs>
        <linearGradient id="fgCrownGold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF6A8" />
          <stop offset="45%" stopColor="#F9BC26" />
          <stop offset="100%" stopColor="#C87200" />
        </linearGradient>
      </defs>
      <path
        d="M8 29 L5 13 L15.5 21 L24 8.5 L32.5 21 L43 13 L40 29 Z"
        fill="url(#fgCrownGold)"
        stroke="#FFF8D2"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <rect x="8" y="30.5" width="32" height="4" rx="2" fill="url(#fgCrownGold)" stroke="#FFF8D2" strokeWidth="1" />
      <circle cx="5" cy="11" r="2.7" fill="#FFE67A" stroke="#C87200" strokeWidth="0.9" />
      <circle cx="24" cy="6.5" r="3.1" fill="#FFE67A" stroke="#C87200" strokeWidth="0.9" />
      <circle cx="43" cy="11" r="2.7" fill="#FFE67A" stroke="#C87200" strokeWidth="0.9" />
    </svg>
  );
}

export function Me() {
  const real = apiConfigured();
  const nav = useNavigate();
  const qc = useQueryClient();
  const d = useDemo();
  const goBack = useGoBack("/");
  const [bankOpen, setBankOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [demoPreviewAvatar, setDemoPreviewAvatar] = useState("");
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);

  const dashQ = useQuery({
    queryKey: ["me-dashboard"],
    queryFn: () => api.get<ApiDashboard>("/me/dashboard"),
    enabled: real,
    retry: false,
    staleTime: 30_000,
  });
  const walletQ = useQuery({
    queryKey: ["me-wallet"],
    queryFn: () => api.get<{ wallet: ApiWallet; bankAccounts: ApiBankAccount[]; recentTransactions: ApiTransaction[] }>("/me/wallet"),
    enabled: real && !dashQ.isError,
    retry: false,
    staleTime: 15_000,
  });
  const unauth = real && dashQ.isError && dashQ.error instanceof ApiError && dashQ.error.status === 401;
  const pdfUrl = usePublicPdfUrl(d.support?.pdfUrl);

  const demoUser = !real && d.currentUserId ? d.users.find(u => u.id === d.currentUserId) : undefined;
  const displayName = real ? (dashQ.data?.user.name ?? "Member") : (demoUser?.name ?? user.name);
  const displayId = real ? (dashQ.data?.user.id ?? "—") : (demoUser?.id ?? user.id);
  const { avatarSrc, rawAvatarSrc, customAvatarUrl, isDefault } = resolveAvatarSrc({
    real,
    apiAvatarUrl: dashQ.data?.profile.avatarUrl ?? null,
    demoAvatarUrl: demoUser?.avatarUrl ?? (demoPreviewAvatar || null),
    failedSrc: failedAvatarSrc,
  });
  const hasCustomAvatar = Boolean(customAvatarUrl);
  const rawStatus = real ? (dashQ.data?.user.status ?? "active") : (demoUser?.status ?? "active");
  const statusLabel = `${rawStatus.charAt(0).toUpperCase()}${rawStatus.slice(1)} Member`;

  const liveWallet = dashQ.data?.wallet ?? walletQ.data?.wallet;
  const withdrawBalance = real ? (liveWallet?.withdrawableBalance ?? 0) : (demoUser?.balance ?? user.balance);
  const todayIncome = real ? (dashQ.data?.todayIncome ?? 0) : user.todayIncome;
  const rechargeBalance = real ? (liveWallet?.depositBalance ?? 0) : 0;
  const teamIncome = real ? (dashQ.data?.teamIncome ?? 0) : user.teamIncome;
  const totalProducts = real ? (dashQ.data?.totalInvested ?? 0) : user.totalProducts;
  const totalIncome = real ? (liveWallet?.totalEarned ?? 0) : user.earnings;

  const walletStats = [
    { label: "Withdraw\nBalance", value: withdrawBalance, icon: Wallet, fill: true },
    { label: "Today Income", value: todayIncome, icon: CalendarCheck, fill: false },
    { label: "Recharge\nBalance", value: rechargeBalance, icon: Smartphone, fill: false },
    { label: "Team Income", value: teamIncome, icon: Users, fill: true },
    { label: "Total\nProducts", value: totalProducts, icon: Gift, fill: true },
    { label: "Total Income", value: totalIncome, icon: TrendingUp, fill: false },
  ] as const;

  const copyUserId = () => {
    void navigator.clipboard?.writeText(displayId);
    toast.success("User ID copied");
  };

  const handleAvatarSaved = (nextUrl: string) => {
    setFailedAvatarSrc(null);
    if (real) {
      qc.setQueryData<ApiDashboard>(["me-dashboard"], prev =>
        prev ? { ...prev, profile: { ...prev.profile, avatarUrl: nextUrl } } : prev,
      );
      void qc.invalidateQueries({ queryKey: ["me-dashboard"] });
      return;
    }
    if (demoUser) {
      d.updateUser?.(demoUser.id, { avatarUrl: nextUrl });
    } else {
      setDemoPreviewAvatar(nextUrl);
    }
  };

  const logout = () => {
    if (real) {
      void api.post("/auth/logout").catch(() => {});
      qc.clear();
    }
    d.logout();
    toast("Logged out");
    void nav({ to: "/login", replace: true });
  };

  return (
    <MobileShell activeTab="/me" className="pb-me-ref relative isolate">
      {/* Top glossy crimson wave hero + silk background folds + right ribbon swoosh */}
      <svg
        viewBox="0 0 430 440"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 -z-10 h-[440px] w-full"
      >
        <defs>
          <linearGradient id="fgTopRedMain" x1="0%" y1="0%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#930010" />
            <stop offset="48%" stopColor="#FF101B" />
            <stop offset="100%" stopColor="#7C000E" />
          </linearGradient>
          <linearGradient id="fgTopRedRibbon" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF353E" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#CC0014" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#8A000F" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id="fgSilkHighlight" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F5E5E7" stopOpacity="0.7" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#FADCE0" stopOpacity="0.5" />
          </linearGradient>
        </defs>

        {/* Main deep red header region */}
        <path d="M0 0 H430 V74 C365 56 320 116 225 112 C135 108 65 138 0 116 Z" fill="url(#fgTopRedMain)" />
        {/* Glossy diagonal light sheen inside red header */}
        <path d="M180 0 H430 V58 C345 48 295 88 215 95 C140 100 95 62 180 0 Z" fill="#FF3A42" fillOpacity="0.32" />
        {/* Curved white silk ribbon flowing across lower header */}
        <path d="M0 116 C65 138 135 108 225 112 C320 116 365 56 430 74 V162 C360 144 295 162 210 170 C110 180 42 150 0 146 Z" fill="url(#fgSilkHighlight)" />
        {/* Secondary soft wave fold */}
        <path d="M0 132 C95 166 205 114 335 124 C382 128 408 118 430 108 V200 C335 182 225 198 0 176 Z" fill="#ffffff" fillOpacity="0.88" />

        {/* Flowing crimson curl sweeping along right margin behind dots and beside My Wallet */}
        <path d="M295 94 C355 58 402 48 430 62 V114 C392 98 345 102 295 94 Z" fill="url(#fgTopRedRibbon)" opacity="0.92" />
        <path d="M430 182 C388 220 356 268 386 330 C402 362 418 388 430 410 Z" fill="url(#fgTopRedRibbon)" opacity="0.92" />
        <path d="M430 225 C404 256 392 294 416 348 L430 374 Z" fill="#FF4B55" opacity="0.45" />
      </svg>

      {/* Decorative side dot grids */}
      <div className="pb-me-dot-grid-light pointer-events-none absolute left-4 top-[54px] h-9 w-12" aria-hidden="true" />
      <div className="pb-me-dot-grid pointer-events-none absolute right-4 top-[134px] h-11 w-10" aria-hidden="true" />

      {/* Top Navigation Row inside Red Header */}
      <header className="relative z-10 flex h-12 items-center justify-between px-3 pt-1 text-white">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={goBack}
          aria-label="Back"
          className="text-white hover:bg-white/15 hover:text-white"
        >
          <ChevronLeft className="h-6 w-6" strokeWidth={2.5} />
        </Button>
        <h1 className="text-[18px] font-bold tracking-tight text-white">Me</h1>
        <Button asChild variant="ghost" size="icon" className="text-white hover:bg-white/15 hover:text-white">
          <Link to="/profile" aria-label="Settings">
            <Settings className="h-[22px] w-[22px]" strokeWidth={2} />
          </Link>
        </Button>
      </header>

      {unauth ? (
        <main className="pb-content relative z-10 mt-10 pt-2">
          <div className="rounded-[22px] border border-white bg-white/90 p-6 text-center shadow-[0_10px_28px_rgba(169,0,22,0.12)] backdrop-blur-md">
            <h2 className="text-lg font-bold text-neutral-900">Sign in to Fruitgo</h2>
            <p className="mt-1 text-sm text-neutral-600">View your wallet, bank details, referrals, and investments.</p>
            <div className="mt-4 flex justify-center gap-3">
              <Button asChild className="rounded-full bg-gradient-to-r from-[#FF101B] to-[#A90016] text-white shadow-[0_4px_14px_rgba(255,16,27,0.3)]">
                <Link to="/login">Log In</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full border-[#FF101B]/45 text-[#C8001A]">
                <Link to="/signup">Sign Up</Link>
              </Button>
            </div>
          </div>
        </main>
      ) : (
        <>
          {/* Centered Profile Section */}
          <section className="relative z-10 mt-1 px-4 text-center">
            <div className="relative mx-auto inline-block">
              <button
                type="button"
                onClick={() => setAvatarOpen(true)}
                aria-label="Change profile photo"
                className="group relative block cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F9BC26]"
              >
                <div className="pb-me-avatar-ring rounded-full p-[3.5px]">
                  <div className="h-[88px] w-[88px] overflow-hidden rounded-full border-[2.5px] border-white bg-[#FDECEF]">
                    <img
                      src={avatarSrc}
                      alt={displayName}
                      onError={() => setFailedAvatarSrc(rawAvatarSrc)}
                      className={avatarImgClass(isDefault)}
                    />
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 right-0 z-20 grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-gradient-to-br from-[#FF101B] to-[#A90016] text-white shadow-md transition-transform group-hover:scale-105"
                >
                  <Camera className="h-3.5 w-3.5" strokeWidth={2.3} />
                </span>
              </button>
              <GoldCrownSticker />
            </div>

            <div className="mt-1.5 flex items-center justify-center gap-1.5">
              <h2 className="text-[21px] font-extrabold leading-tight tracking-tight text-[#111113]">{displayName}</h2>
              <span
                title="Verified Member"
                aria-label="Verified Member"
                className="grid h-[18px] w-[18px] place-items-center rounded-full bg-gradient-to-br from-[#FF101B] to-[#A90016] text-white shadow-xs"
              >
                <Check className="h-3 w-3" strokeWidth={3.4} />
              </span>
            </div>

            <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[13px] font-medium text-[#3b3b40]">
              <span>User ID: {displayId}</span>
              <button
                type="button"
                onClick={copyUserId}
                aria-label="Copy User ID"
                className="inline-flex h-5 w-5 items-center justify-center rounded text-[#27272a] transition-colors hover:bg-[#FF101B]/10 hover:text-[#D90016]"
              >
                <Copy className="h-3.5 w-3.5" strokeWidth={2.2} />
              </button>
            </div>

            <div className="mt-2 flex items-center justify-center gap-2.5">
              <span className="h-px w-14 bg-gradient-to-r from-transparent to-[#D90016]/75" aria-hidden="true" />
              <span className="pb-me-badge-pill inline-flex items-center gap-1.5 rounded-full px-4 py-[3px] text-[11.5px] font-bold tracking-tight text-white">
                <Crown className="h-3.5 w-3.5 fill-[#FFD95E] text-[#FFD95E]" />
                {statusLabel}
              </span>
              <span className="h-px w-14 bg-gradient-to-l from-transparent to-[#D90016]/75" aria-hidden="true" />
            </div>
          </section>

          <main className="pb-content relative z-10 space-y-3 pt-3">
            {/* My Wallet Card with Curved Red Header & 6 Rounded White Stat Cards */}
            <section
              aria-label="My Wallet"
              className="overflow-hidden rounded-[22px] border border-white/90 bg-white/85 shadow-[0_10px_28px_rgba(169,0,22,0.12)] backdrop-blur-md"
            >
              {/* Signature Curved Red Header */}
              <div className="relative h-[48px] bg-gradient-to-b from-[#FFEFF2] to-[#FFF6F8]">
                <svg
                  viewBox="0 0 398 48"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <defs>
                    <linearGradient id="fgWalletHeadGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#FF141E" />
                      <stop offset="50%" stopColor="#DC0016" />
                      <stop offset="100%" stopColor="#A90016" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 0 H398 V46 C332 46 286 24 226 36 C172 47 132 48 0 48 Z"
                    fill="url(#fgWalletHeadGrad)"
                  />
                  <path
                    d="M0 0 H205 C175 18 140 34 0 38 Z"
                    fill="#FF4A53"
                    fillOpacity="0.22"
                  />
                </svg>

                <div className="relative z-10 flex h-full items-center justify-between px-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-9 w-9 place-items-center rounded-full border border-white/40 bg-gradient-to-br from-[#FF3B45] to-[#B00015] shadow-[0_3px_10px_rgba(120,0,14,0.35)]">
                      <Wallet className="h-[19px] w-[19px] text-white" strokeWidth={2.2} />
                    </span>
                    <span className="text-[16px] font-bold tracking-tight text-white">My Wallet</span>
                  </div>
                  <Link
                    to="/wallet"
                    className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-white/95 hover:text-white"
                  >
                    View Details
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              {/* 3x2 Grid of 6 Individual White/Pink Stat Cards */}
              <div className="grid grid-cols-3 gap-2 bg-gradient-to-b from-[#FFF1F3]/85 to-[#FFF9FA]/95 p-2.5">
                {walletStats.map(({ label, value, icon: Icon, fill }) => (
                  <div
                    key={label}
                    className="flex min-h-[76px] flex-col justify-between rounded-[15px] border border-[#FFCED5]/65 bg-white/95 px-2 py-2.5 shadow-[0_3px_10px_rgba(169,0,22,0.06)]"
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon
                        className={`h-[21px] w-[21px] shrink-0 text-[#DF0016] ${fill ? "fill-[#DF0016]/15" : ""}`}
                        strokeWidth={2.1}
                      />
                      <span className="whitespace-pre-line text-[10.5px] font-medium leading-[1.15] text-[#17171a]">
                        {label}
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-center text-[15.5px] font-extrabold leading-none tracking-tight text-[#0e0e11] tabular-nums">
                      {inr(value)}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Equal-Width Withdraw & Recharge Buttons */}
            <div className="grid grid-cols-2 gap-3">
              <Button
                asChild
                className="pb-me-withdraw-btn h-[44px] rounded-full border-0 text-[14px] font-bold text-white hover:opacity-95"
              >
                <Link to="/withdraw">
                  <ArrowUpFromLine className="h-[18px] w-[18px]" strokeWidth={2.5} />
                  Withdraw
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="h-[44px] rounded-full border-[1.5px] border-[#A80014] bg-white text-[14px] font-bold text-[#B80015] shadow-[0_4px_12px_rgba(169,0,22,0.08)] hover:bg-[#FFF2F4] hover:text-[#900010]"
              >
                <Link to="/deposit">
                  <Smartphone className="h-[18px] w-[18px]" strokeWidth={2.2} />
                  Recharge
                </Link>
              </Button>
            </div>

            {/* White Glass Menu Card */}
            <nav
              aria-label="Account Menu"
              className="divide-y divide-[#F3DCE0] overflow-hidden rounded-[22px] border border-white bg-white/90 shadow-[0_10px_28px_rgba(169,0,22,0.09)] backdrop-blur-md"
            >
              <Link to="/investments" className="pb-me-menu-row">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#FF2A32] to-[#B00015] text-white shadow-[0_2px_8px_rgba(220,0,22,0.3)]">
                  <Gift className="h-4 w-4" />
                </span>
                <span className="flex-1 text-left">My Investments</span>
                <ChevronRight className="h-4 w-4 text-[#16161a]" />
              </Link>

              <Link to="/gift-code" className="pb-me-menu-row">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#FF2A32] to-[#B00015] text-white shadow-[0_2px_8px_rgba(220,0,22,0.3)]">
                  <Gift className="h-4 w-4" />
                </span>
                <span className="flex-1 text-left">Gift Code</span>
                <ChevronRight className="h-4 w-4 text-[#16161a]" />
              </Link>

              <button
                type="button"
                onClick={() => {
                  if (real) setBankOpen(true);
                  else toast("Sign in to manage saved bank accounts");
                }}
                className="pb-me-menu-row"
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#FF2A32] to-[#B00015] text-white shadow-[0_2px_8px_rgba(220,0,22,0.3)]">
                  <Landmark className="h-4 w-4" />
                </span>
                <span className="flex-1 text-left">Bank Accounts</span>
                <ChevronRight className="h-4 w-4 text-[#16161a]" />
              </button>

              <Link to="/notifications" className="pb-me-menu-row">
                <span className="grid h-7 w-7 shrink-0 place-items-center text-[#D40018]">
                  <Bell className="h-[21px] w-[21px]" strokeWidth={2.1} />
                </span>
                <span className="flex-1 text-left">Notifications</span>
                <ChevronRight className="h-4 w-4 text-[#16161a]" />
              </Link>

              <Link to="/profile" className="pb-me-menu-row">
                <span className="grid h-7 w-7 shrink-0 place-items-center text-[#D40018]">
                  <KeyRound className="h-[21px] w-[21px]" strokeWidth={2.1} />
                </span>
                <span className="flex-1 text-left">Profile & Password</span>
                <ChevronRight className="h-4 w-4 text-[#16161a]" />
              </Link>

              {pdfUrl && (
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  className="pb-me-menu-row"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center text-[#D40018]">
                    <FileDown className="h-[21px] w-[21px]" strokeWidth={2.1} />
                  </span>
                  <span className="flex-1 text-left">Download PDF</span>
                  <ChevronRight className="h-4 w-4 text-[#16161a]" />
                </a>
              )}

              <button type="button" onClick={logout} className="pb-me-menu-row">
                <span className="grid h-7 w-7 shrink-0 place-items-center text-[#D40018]">
                  <LogOut className="h-[21px] w-[21px]" strokeWidth={2.1} />
                </span>
                <span className="flex-1 text-left">Logout</span>
                <ChevronRight className="h-4 w-4 text-[#16161a]" />
              </button>
            </nav>
          </main>

          {bankOpen && (
            <Dialog open onOpenChange={setBankOpen}>
              <DialogContent className="w-[calc(100%-2rem)] max-w-[390px] max-h-[88dvh] overflow-y-auto rounded-2xl p-5">
                <DialogHeader>
                  <DialogTitle>Bank Accounts</DialogTitle>
                  <DialogDescription>Manage your saved bank accounts for withdrawals.</DialogDescription>
                </DialogHeader>
                <BankAccountsManager accounts={walletQ.data?.bankAccounts ?? []} inlineAdd />
              </DialogContent>
            </Dialog>
          )}

          {avatarOpen && (
            <AvatarUploadDialog
              open
              onOpenChange={setAvatarOpen}
              currentSrc={avatarSrc}
              hasCustomAvatar={hasCustomAvatar}
              displayName={displayName}
              real={real}
              onAvatarSaved={handleAvatarSaved}
            />
          )}
        </>
      )}
    </MobileShell>
  );
}

