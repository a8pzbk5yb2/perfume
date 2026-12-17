import { Link } from "@tanstack/react-router";
import { ChevronLeft, Home, Gem, Users, Wallet, User } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useGoBack, type SafeBackPath } from "@/lib/navigation";
import emptyImage from "@/assets/powerbank-empty.webp.asset.json";

function FruitgoMark() {
  return (
    <svg viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <circle cx="18" cy="18" r="17" fill="oklch(1 0 0 / 0.96)" />
      <path d="M18.5 10.5c1.8-2.6 4.8-3.8 7-3.2-.2 2.4-2 4.9-4.8 5.2-.9.1-1.6-.4-2.2-2Z" fill="#63AB52" />
      <path d="M18 11.5c.3-2 .9-3.6 2-4.6" stroke="#0A2803" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M18 12.8c-1.8-.9-4.5-.8-6.4.9-2.8 2.5-2.9 7.6-.8 11.4 1.4 2.5 3.6 3.9 5.3 3.4.9-.3 1.4-.5 1.9-.5s1 .2 1.9.5c1.7.5 3.9-.9 5.3-3.4 2.1-3.8 2-8.9-.8-11.4-1.9-1.7-4.6-1.8-6.4-.9Z" fill="#5B8C51" stroke="#0A2803" strokeWidth="1.3" />
      <path d="M13 17.5c.4-1.3 1.2-2.2 2.2-2.6" stroke="#EDDD5E" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return <div className={`pb-logo ${className}`}><FruitgoMark /><span>Fruit<span className="text-lime">Go</span></span></div>;
}

const tabs = [
  { to: "/", label: "Home", icon: Home }, { to: "/plans", label: "Plans", icon: Gem },
  { to: "/team", label: "Team", icon: Users }, { to: "/wallet", label: "Wallet", icon: Wallet },
  { to: "/me", label: "Me", icon: User },
] as const;

export function MobileShell({ children, nav = true, className = "", activeTab }: { children: ReactNode; nav?: boolean; className?: string; activeTab?: typeof tabs[number]["to"] }) {
  return <div className="pb-stage"><div className={`pb-app ${nav ? "has-nav" : ""} ${className}`}>
    {children}
    {nav && <nav className="pb-bottom-nav" aria-label="Main navigation">
      {tabs.map(({ to, label, icon: Icon }) => <Link key={to} to={to} activeOptions={{ exact: true }} className={activeTab === to ? "is-current" : ""}><Icon /><span>{label}</span></Link>)}
    </nav>}
  </div></div>;
}

export function PageBar({ title, backTo = "/" }: { title: string; backTo?: SafeBackPath }) {
  const goBack = useGoBack(backTo);
  return <div className="pb-page-bar"><Button type="button" variant="ghost" size="icon" className="text-primary-foreground hover:bg-primary-foreground/10" onClick={goBack} aria-label="Back"><ChevronLeft /></Button><h1>{title}</h1><span className="w-9" /></div>;
}

export function GreenHeader({ title, subtitle, image, back, backTo, pageTitle, children }: { title?: string; subtitle?: string; image?: string; back?: boolean; backTo?: SafeBackPath; pageTitle?: string; children?: ReactNode }) {
  return <header className={`pb-green-header ${back ? "pb-art-header" : ""}`}>
    <PageBar title={pageTitle ?? title ?? "Fruitgo"} backTo={backTo ?? (back ? "/wallet" : "/")} />
    {back ? image && <img className="pb-large-art" src={image} alt="" /> : <div className="pb-feature-banner">
      <div>{title && <h2>{title}</h2>}{subtitle && <p>{subtitle}</p>}</div>
      {image && <img src={image} alt="" />}
    </div>}
    {children}
  </header>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`pb-card ${className}`}>{children}</div>;
}

export function EmptyState({ text }: { text: string }) {
  return <div className="pb-empty"><img src={emptyImage.url} alt="" /><h2>No Transactions Yet</h2><p>{text}</p></div>;
}

export function Pills<T extends string>({ items, value, onChange }: { items: readonly T[]; value: T; onChange: (v: T) => void }) {
  return <div className="pb-pills" role="group" aria-label="Filter">{items.map(i => <Button variant="ghost" key={i} onClick={() => onChange(i)} aria-pressed={value === i} className={value === i ? "is-active" : ""}>{i}</Button>)}</div>;
}

export const meta = (title: string, description: string) => ({ meta: [
  { title: `${title} | FruitGo` }, { name: "description", content: description },
  { property: "og:title", content: `${title} | FruitGo` }, { property: "og:description", content: description },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] });
