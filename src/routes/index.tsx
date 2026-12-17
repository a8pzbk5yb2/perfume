import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Bell, CheckCircle2, ChevronLeft, ChevronRight, Crown, Download, FileDown, Gift, Headphones, MoreVertical, Share, Smartphone, TrendingUp, UserRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import hero from "@/assets/fruitgo-home-hero.webp.asset.json";
import apples from "@/assets/fruitgo-home-apples.webp.asset.json";
import bananas from "@/assets/fruitgo-home-bananas.webp.asset.json";
import oranges from "@/assets/fruitgo-home-oranges.webp.asset.json";
import growth from "@/assets/fruitgo-home-growth.webp.asset.json";
import { JoiningBonusBanner } from "@/components/pb/joining-bonus";
import { CommunityGroupPopup } from "@/components/pb/community-group-popup";
import { Logo, MobileShell, meta } from "@/components/pb/shell";
import { ApiError, api, apiConfigured, type ApiDashboard } from "@/lib/api";
import { avatarImgClass, resolveAvatarSrc } from "@/lib/avatar";
import { inr, user } from "@/lib/demo-data";
import { useOptionalDemo } from "@/lib/demo-store";
import { usePreservedState } from "@/lib/navigation";
import { sanitizeHttpUrl, usePublicPdfUrl } from "@/lib/public-pdf";
import { usePwaInstall } from "@/lib/pwa";

export const Route = createFileRoute("/")({ head: () => meta("Home", "Your Fruitgo balance, plans, rewards and team at a glance."), component: Home });
const fruits = [{ image: apples, name: "Fresh apples" }, { image: bananas, name: "Golden bananas" }, { image: oranges, name: "Fresh oranges" }];
const shortcuts = [
  { label: "Download PDF", icon: FileDown, action: "download-pdf" as const },
  { label: "Gift Code", icon: Gift, to: "/gift-code" },
  { label: "Get App", icon: Download, action: "install-pwa" as const },
  { label: "Support", icon: Headphones, to: "/support" },
] as const;

export function Home() {
  const real = apiConfigured();
  const d = useOptionalDemo();
  const q = useQuery({ queryKey: ["me-dashboard"], queryFn: () => api.get<ApiDashboard>("/me/dashboard"), enabled: real, retry: false, staleTime: 30_000 });
  const guest = real && q.isError && q.error instanceof ApiError && q.error.status === 401;
  const dash = real ? q.data : undefined;
  const [slide, setSlide] = usePreservedState("home-slide", 0);
  const [appGuideOpen, setAppGuideOpen] = useState(false);
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);
  const [dismissedPopupKey, setDismissedPopupKey] = useState<string | null>(null);
  const pwa = usePwaInstall();

  const handleInstallApp = async () => {
    const outcome = await pwa.install();
    if (outcome === "accepted") toast.success("Fruitgo App installed!");
    else if (outcome === "already-installed") toast.info("Fruitgo App is already installed");
    else if (outcome === "manual-guide") setAppGuideOpen(true);
  };
  const demoUser = !real && d?.currentUserId ? d.users.find(u => u.id === d.currentUserId) : undefined;
  const displayName = real ? (dash?.user.name ?? (guest ? "Guest" : "Member")) : (demoUser?.name ?? user.name);
  const { avatarSrc, rawAvatarSrc, isDefault } = resolveAvatarSrc({
    real,
    apiAvatarUrl: dash?.profile.avatarUrl ?? null,
    demoAvatarUrl: demoUser?.avatarUrl ?? null,
    failedSrc: failedAvatarSrc,
  });
  const avail = real ? (dash?.wallet.availableBalance ?? 0) : (demoUser?.balance ?? user.balance);
  const wdr = real ? (dash?.wallet.withdrawableBalance ?? 0) : user.earnings;
  const dep = real ? (dash?.wallet.depositBalance ?? 0) : user.balance;
  const showJoiningOffer = !real || guest || dash?.joiningBonusEligible === true;
  const pdfUrl = usePublicPdfUrl(d?.support?.pdfUrl);

  const demoHasConfirmedDeposit = Boolean(
    !real &&
      demoUser &&
      (d?.requests.some(r => r.userId === demoUser.id && r.kind === "deposit" && r.status === "approved") ||
        d?.transactions.some(t => t.userId === demoUser.id && t.type === "Deposit" && t.status === "success")),
  );
  const eligibleDepositor = real ? Boolean(dash && !guest && dash.hasDeposited !== false) : demoHasConfirmedDeposit;
  const communityGroupUrl = sanitizeHttpUrl(
    eligibleDepositor ? (real ? dash?.communityGroupUrl : d?.support?.whatsappGroupUrl) : null,
  );
  const popupKey = communityGroupUrl
    ? `fg_community_popup_dismissed:${real ? (dash?.user.id ?? "") : (demoUser?.id ?? "")}:${communityGroupUrl}`
    : null;
  const communityPopupDismissed = (() => {
    if (!popupKey) return false;
    if (dismissedPopupKey === popupKey) return true;
    try {
      return typeof sessionStorage !== "undefined" && sessionStorage.getItem(popupKey) === "1";
    } catch {
      return false;
    }
  })();
  const closeCommunityPopup = () => {
    if (!popupKey) return;
    setDismissedPopupKey(popupKey);
    try {
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem(popupKey, "1");
    } catch {
      // Ignore storage failures in restricted private browsing modes.
    }
  };

  return <MobileShell className="pb-home-reference">
    <header className="fg-home-top"><Logo /><Button asChild variant="ghost" size="icon" className="fg-header-icon" aria-label="Notifications"><Link to={guest ? "/login" : "/notifications"}><Bell />{(dash?.unreadNotifications ?? 0) > 0 && <span className="fg-notification-dot" />}</Link></Button></header>
    <main className="fg-home-content">
      <section className="fg-home-hero">
        <img src={hero.url} alt="Fresh fruit basket in an orchard with a woman holding an apple" fetchPriority="high" />
        <div className="fg-hero-copy"><h1>Fruit<span>go</span></h1><p>Grow Together…</p><div className="fg-hero-ribbon">Smart Earning<br />With Fruitgo</div><Button asChild size="sm" className="fg-hero-action"><Link to={guest ? "/login" : "/plans"}>Explore Plans <ChevronRight /></Link></Button></div>
      </section>
      <section className="fg-fruit-carousel" aria-label="Fruit collection">
        <div className="fg-fruit-grid">{fruits.map((_, i) => { const fruit = fruits[(i + slide) % fruits.length]; return fruit ? <img key={fruit.name} src={fruit.image.url} alt={fruit.name} /> : null; })}</div>
        <Button variant="outline" size="icon" className="fg-carousel-arrow fg-carousel-prev" aria-label="Previous fruits" onClick={() => setSlide(s => (s + 2) % 3)}><ChevronLeft /></Button>
        <Button variant="outline" size="icon" className="fg-carousel-arrow fg-carousel-next" aria-label="Next fruits" onClick={() => setSlide(s => (s + 1) % 3)}><ChevronRight /></Button>
        <div className="fg-carousel-dots">{fruits.map((f, i) => <Button key={f.name} variant="ghost" size="icon" aria-label={`Fruit slide ${i + 1}`} aria-pressed={slide === i} className={slide === i ? "is-selected" : ""} onClick={() => setSlide(i)} />)}</div>
      </section>
      <section className="fg-welcome" aria-label="Wallet overview">
        <div className="fg-welcome-main">
          <div className="fg-member-avatar">
            <Crown className="fg-member-crown" />
            {guest ? (
              <UserRound className="fg-member-fallback" />
            ) : (
              <div className="h-full w-full overflow-hidden rounded-full bg-[#FDECEF]">
                <img
                  src={avatarSrc}
                  alt={displayName}
                  onError={() => setFailedAvatarSrc(rawAvatarSrc)}
                  className={avatarImgClass(isDefault)}
                />
              </div>
            )}
          </div>
          <div className="fg-member-copy"><p>Welcome back,</p><h2>{displayName}<BadgeCheck /></h2><span>Keep Growing with Fruitgo…</span></div>
          <div className="fg-available"><p>Available Balance</p><strong>{inr(avail)}</strong><TrendingUp /></div>
        </div>
        <div className="fg-wallet-actions"><span>Deposits <b>{inr(dep)}</b></span><span>Earnings <b>{inr(wdr)}</b></span></div>
      </section>
      <nav className="fg-home-shortcuts" aria-label="Quick actions">
        {shortcuts.map(item => {
          const Icon = item.icon;
          if ("action" in item) {
            if (item.action === "download-pdf") {
              if (pdfUrl) {
                return (
                  <Button asChild key={item.label} variant="outline" className="fg-shortcut">
                    <a href={pdfUrl} target="_blank" rel="noopener noreferrer" download>
                      <Icon /><span>{item.label}<ChevronRight /></span>
                    </a>
                  </Button>
                );
              }
              return (
                <Button
                  key={item.label}
                  type="button"
                  variant="outline"
                  className="fg-shortcut"
                  onClick={() => toast.info("PDF is not available yet")}
                >
                  <Icon /><span>{item.label}<ChevronRight /></span>
                </Button>
              );
            }
            return (
              <Button key={item.label} type="button" variant="outline" className="fg-shortcut" onClick={() => void handleInstallApp()}>
                <Icon /><span>{item.label}<ChevronRight /></span>
              </Button>
            );
          }
          return (
            <Button asChild variant="outline" key={item.to} className="fg-shortcut">
              <Link to={guest && item.to !== "/support" ? "/login" : item.to}>
                <Icon /><span>{item.label}<ChevronRight /></span>
              </Link>
            </Button>
          );
        })}
      </nav>
      {showJoiningOffer && <JoiningBonusBanner to={guest ? "/login" : "/plans"} />}
      <Link to={guest ? "/login" : "/plans"} className="fg-growth"><img src={growth.url} alt="Gold growth chart, coins and a growing seedling" /><div><h2>Fruit<span>go</span></h2><p>Better Opportunity<br /><em>Brighter Future…</em></p></div></Link>
    </main>
    {communityGroupUrl && (
      <CommunityGroupPopup
        open={!communityPopupDismissed}
        groupUrl={communityGroupUrl}
        onClose={closeCommunityPopup}
      />
    )}
    {appGuideOpen && (
      <Dialog open onOpenChange={setAppGuideOpen}>
        <DialogContent className="max-w-[360px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-primary/10 text-primary">
                <Smartphone className="h-4 w-4" />
              </span>
              Install Fruitgo App
            </DialogTitle>
            <DialogDescription className="text-xs">
              Add Fruitgo to your home screen for one-tap access and full-screen app experience.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 text-xs">
            {pwa.isIos ? (
              <>
                <div className="flex items-start gap-2.5 rounded-xl border bg-muted/50 p-3">
                  <Share className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <p>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</p>
                </div>
                <div className="flex items-start gap-2.5 rounded-xl border bg-muted/50 p-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <p>2. Scroll down and select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</p>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start gap-2.5 rounded-xl border bg-muted/50 p-3">
                  <MoreVertical className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <p>1. Open your browser menu (<strong>⋮</strong>) in the top corner.</p>
                </div>
                <div className="flex items-start gap-2.5 rounded-xl border bg-muted/50 p-3">
                  <Download className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <p>2. Tap <strong>Install app</strong> or <strong>Add to Home screen</strong> to install Fruitgo.</p>
                </div>
              </>
            )}
          </div>
          <Button type="button" className="w-full rounded-full" onClick={() => setAppGuideOpen(false)}>Got it</Button>
        </DialogContent>
      </Dialog>
    )}
  </MobileShell>;
}
