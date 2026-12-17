import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, ChevronLeft, ChevronRight, CreditCard, Eye, EyeOff, FileText, Globe, Headphones, History, Info as Info2, KeyRound, LayoutGrid, Lock, Mail, MessageCircle, MessageSquare, RotateCcw, Save, Send, Server, Settings, ShieldCheck, Sparkles, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import laptop from "@/assets/powerbank-home.webp.asset.json";
import wallet from "@/assets/pb-wallet.webp.asset.json";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { meta } from "@/components/pb/shell";
import { Section, Table } from "@/components/panel/ui";
import { WithdrawalSettingsFields } from "@/components/panel/withdrawal-settings-fields";
import { api, apiConfigured, errMessage, type ApiActivityLog, type ApiAdminSecretMeta, type ApiAdminSettingsResponse, type WithdrawalSettings } from "@/lib/api";
import { fmtDate, useOptionalDemo } from "@/lib/demo-store";
import { sanitizeHttpUrl } from "@/lib/public-pdf";
import { validateWithdrawalSettingsForm, withdrawalSettingsToForm, type WithdrawalSettingsFormValues } from "@/lib/withdrawal";

export const Route = createFileRoute("/admin/settings")({ head: () => meta("Settings", "Fruitgo platform settings and activity logs."), component: SettingsPage });

type SecretKey = "mxpay_api_key" | "mxpay_webhook_token" | "sms_api_key";

function randomHex48(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

export function SettingsPage() {
  const qc = useQueryClient(); const real = apiConfigured(); const demo = useOptionalDemo();
  const [logPage, setLogPage] = useState(1);
  const settQ = useQuery({ queryKey: ["admin-settings"], queryFn: () => api.get<ApiAdminSettingsResponse>("/admin/settings"), enabled: real, staleTime: 30_000 });
  const wdrQ = useQuery({ queryKey: ["admin-withdrawal-settings"], queryFn: () => api.get<{ settings: WithdrawalSettings }>("/admin/withdrawal-settings"), enabled: real, staleTime: 30_000 });
  const logsQ = useQuery({ queryKey: ["admin-activity-logs", logPage], queryFn: () => api.get<{ items: ApiActivityLog[]; total: number; page: number; perPage: number }>(`/admin/activity-logs?page=${logPage}&perPage=10`), enabled: real, staleTime: 15_000 });

  const [siteName, setSiteName] = useState("Fruitgo");
  const [logoText, setLogoText] = useState("Fruitgo");
  const [supportContact, setSupportContact] = useState("support@fruitgo.in");
  const [supportWhatsapp, setSupportWhatsapp] = useState(() => (real ? "" : (demo?.support.whatsapp ?? "")));
  const [supportTelegram, setSupportTelegram] = useState(() => (real ? "" : (demo?.support.telegram ?? "")));
  const [websiteUrl, setWebsiteUrl] = useState("https://fruitgo.in");
  const [policyVersion, setPolicyVersion] = useState("2026-11");
  const [pdfUrl, setPdfUrl] = useState(() => (real ? "" : (demo?.support.pdfUrl ?? "")));
  const [whatsappGroupUrl, setWhatsappGroupUrl] = useState(() => (real ? "" : (demo?.support.whatsappGroupUrl ?? "")));
  const [regOpen, setRegOpen] = useState(true);
  const [maint, setMaint] = useState(false);

  const [mxpayChid, setMxpayChid] = useState("");
  const [mxpayBaseUrl, setMxpayBaseUrl] = useState("https://mxpay.one");
  const [mxpayApiKey, setMxpayApiKey] = useState("");
  const [mxpayWebhookToken, setMxpayWebhookToken] = useState("");

  const [smsProvider, setSmsProvider] = useState<"log" | "blacksms">("log");
  const [smsApiKey, setSmsApiKey] = useState("");
  const [smsSenderId, setSmsSenderId] = useState("");
  const [smsRoute, setSmsRoute] = useState("1");
  const [wdrForm, setWdrForm] = useState<WithdrawalSettingsFormValues>(() =>
    withdrawalSettingsToForm(real ? undefined : demo?.withdrawalSettings),
  );

  const [savingToggle, setSavingToggle] = useState(false);
  const [curPw, setCurPw] = useState(""); const [newPw, setNewPw] = useState(""); const [confirmPw, setConfirmPw] = useState("");
  const [busySection, setBusySection] = useState<null | "general" | "support" | "community" | "gateway" | "sms" | "withdrawal" | "pw">(null);

  useEffect(() => {
    const s = settQ.data?.settings;
    if (!s) return;
    if (s["site_name"]) setSiteName(s["site_name"]);
    if (s["logo_text"]) setLogoText(s["logo_text"]);
    if (s["support_contact"]) setSupportContact(s["support_contact"]);
    setSupportWhatsapp(s["support_whatsapp"] ?? "");
    setSupportTelegram(s["support_telegram"] ?? "");
    if (s["website_url"]) setWebsiteUrl(s["website_url"]);
    if (s["policy_version"]) setPolicyVersion(s["policy_version"]);
    setPdfUrl(s["pdf_url"] ?? "");
    setWhatsappGroupUrl(s["whatsapp_group_url"] ?? "");
    if (s["registration_open"] !== undefined) setRegOpen(s["registration_open"] === "1");
    if (s["maintenance_mode"] !== undefined) setMaint(s["maintenance_mode"] === "1");
    if (s["mxpay_chid"] !== undefined) setMxpayChid(s["mxpay_chid"]);
    if (s["mxpay_base_url"]) setMxpayBaseUrl(s["mxpay_base_url"]);
    if (s["sms_provider"] === "log" || s["sms_provider"] === "blacksms") setSmsProvider(s["sms_provider"]);
    if (s["sms_sender_id"] !== undefined) setSmsSenderId(s["sms_sender_id"]);
    if (s["sms_route"]) setSmsRoute(s["sms_route"]);
  }, [settQ.data]);

  useEffect(() => {
    if (wdrQ.data?.settings) setWdrForm(withdrawalSettingsToForm(wdrQ.data.settings));
  }, [wdrQ.data]);

  const applySettingsSave = async (section: "general" | "support" | "community" | "gateway" | "sms", payload: Record<string, unknown>, onOk?: () => void, successMsg = "Platform settings saved") => {
    if (!real) { toast.success("Saved locally — prototype controls don't change any real service"); return; }
    setBusySection(section);
    try {
      const result = await api.put<ApiAdminSettingsResponse>("/admin/settings", payload);
      qc.setQueryData(["admin-settings"], result);
      void qc.invalidateQueries({ queryKey: ["admin-activity-logs"] });
      onOk?.();
      toast.success(successMsg);
    } catch (er) { toast.error(errMessage(er)); }
    finally { setBusySection(null); }
  };

  const saveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPdf = pdfUrl.trim();
    if (trimmedPdf && !sanitizeHttpUrl(trimmedPdf)) {
      toast.error("Enter a valid http:// or https:// PDF link");
      return;
    }
    if (!real) {
      demo?.saveSupport({ pdfUrl: trimmedPdf });
      toast.success("General settings saved (demo)");
      return;
    }
    await applySettingsSave(
      "general",
      {
        site_name: siteName.trim(),
        logo_text: logoText.trim(),
        support_contact: supportContact.trim(),
        website_url: websiteUrl.trim(),
        policy_version: policyVersion.trim(),
        pdf_url: trimmedPdf,
      },
      () => void qc.invalidateQueries({ queryKey: ["public-support"] }),
    );
  };

  const saveSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!real) {
      demo?.saveSupport({ whatsapp: supportWhatsapp.trim(), telegram: supportTelegram.trim() });
      toast.success("Customer support contacts saved (demo)");
      return;
    }
    await applySettingsSave(
      "support",
      {
        support_whatsapp: supportWhatsapp.trim(),
        support_telegram: supportTelegram.trim(),
      },
      () => void qc.invalidateQueries({ queryKey: ["public-support"] }),
      "Customer support contacts saved",
    );
  };

  const saveCommunityGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedGroup = whatsappGroupUrl.trim();
    if (trimmedGroup && !sanitizeHttpUrl(trimmedGroup)) {
      toast.error("Enter a valid http:// or https:// WhatsApp group link");
      return;
    }
    if (!real) {
      demo?.saveSupport({ whatsappGroupUrl: trimmedGroup });
      toast.success("WhatsApp group popup link saved (demo)");
      return;
    }
    await applySettingsSave(
      "community",
      { whatsapp_group_url: trimmedGroup },
      () => void qc.invalidateQueries({ queryKey: ["me-dashboard"] }),
      trimmedGroup ? "WhatsApp group link saved" : "WhatsApp group popup cleared",
    );
  };

  const saveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      mxpay_chid: mxpayChid.trim(),
      mxpay_base_url: mxpayBaseUrl.trim(),
    };
    if (mxpayApiKey.trim()) payload["mxpay_api_key"] = mxpayApiKey.trim();
    if (mxpayWebhookToken.trim()) payload["mxpay_webhook_token"] = mxpayWebhookToken.trim();
    await applySettingsSave(
      "gateway",
      payload,
      () => { setMxpayApiKey(""); setMxpayWebhookToken(""); },
      "Gateway settings saved (keys stored AES-256-GCM encrypted)",
    );
  };

  const saveSms = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      sms_provider: smsProvider,
      sms_sender_id: smsSenderId.trim(),
      sms_route: Number(smsRoute) || 1,
    };
    if (smsApiKey.trim()) payload["sms_api_key"] = smsApiKey.trim();
    await applySettingsSave(
      "sms",
      payload,
      () => setSmsApiKey(""),
      "SMS gateway settings saved (API key stored AES-256-GCM encrypted)",
    );
  };

  const saveWithdrawalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = validateWithdrawalSettingsForm(wdrForm);
    if (!parsed.ok) { toast.error(parsed.error); return; }
    if (!real) {
      demo?.saveWithdrawalSettings(parsed.payload);
      toast.success("Withdrawal settings saved (demo)");
      return;
    }
    setBusySection("withdrawal");
    try {
      const res = await api.put<{ settings: WithdrawalSettings }>("/admin/withdrawal-settings", parsed.payload);
      qc.setQueryData(["admin-withdrawal-settings"], res);
      setWdrForm(withdrawalSettingsToForm(res.settings));
      void qc.invalidateQueries({ queryKey: ["withdrawal-settings"] });
      void qc.invalidateQueries({ queryKey: ["admin-withdrawals"] });
      void qc.invalidateQueries({ queryKey: ["admin-activity-logs"] });
      toast.success("Withdrawal settings saved for new requests only");
    } catch (er) { toast.error(errMessage(er)); }
    finally { setBusySection(null); }
  };

  const clearSecret = async (section: "gateway" | "sms", key: SecretKey) => {
    await applySettingsSave(section, { clear_secrets: [key] }, undefined, "Database key cleared — server config.php fallback active");
  };

  const saveToggle = async (key: "registration_open" | "maintenance_mode", val: boolean) => {
    if (!real) return;
    setSavingToggle(true);
    try {
      const result = await api.put<ApiAdminSettingsResponse>("/admin/settings", { [key]: val });
      qc.setQueryData(["admin-settings"], result);
      if (key === "registration_open") setRegOpen(result.settings[key] === "1"); else setMaint(result.settings[key] === "1");
      void qc.invalidateQueries({ queryKey: ["platform-status"] });
      void qc.invalidateQueries({ queryKey: ["admin-settings"] }); void qc.invalidateQueries({ queryKey: ["admin-activity-logs"] });
      toast.success("Setting updated");
    } catch (er) { toast.error(errMessage(er)); }
    finally { setSavingToggle(false); }
  };

  const changeAdminPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!real) { toast.success("Saved locally — prototype controls don't change any real service"); return; }
    if (newPw.length < 8) { toast.error("New password must be at least 8 characters"); return; }
    if (newPw !== confirmPw) { toast.error("Passwords do not match"); return; }
    setBusySection("pw");
    try {
      await api.post("/admin/auth/change-password", { currentPassword: curPw, newPassword: newPw, confirm: confirmPw });
      setCurPw(""); setNewPw(""); setConfirmPw("");
      void qc.invalidateQueries({ queryKey: ["admin-activity-logs"] });
      toast.success("Admin password updated");
    } catch (er) { toast.error(errMessage(er)); }
    finally { setBusySection(null); }
  };

  const secrets = settQ.data?.secrets;
  const logTotalPages = logsQ.data ? Math.max(1, Math.ceil(logsQ.data.total / logsQ.data.perPage)) : 1;

  return <>
    <div className="relative overflow-hidden rounded-2xl bg-banner-gradient p-5 text-primary-foreground shadow-soft md:p-6">
      <div className="flex items-center gap-4"><span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-primary-foreground/15"><Settings className="h-9 w-9" strokeWidth={2.4} /></span>
        <div className="min-w-0"><h2 className="text-2xl font-extrabold md:text-3xl">Platform Settings</h2><p className="text-primary-foreground/90">Configure your platform, encrypted gateway & SMS API keys, and preferences.</p></div>
        <ShieldCheck className="ml-auto hidden h-20 w-20 shrink-0 fill-primary-foreground/20 text-lime md:block" strokeWidth={1.8} /></div>
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="General Settings" icon={LayoutGrid} art={<img src={laptop.url} alt="" className="h-32 object-contain" />} action={<SaveBtn form="general-form" busy={busySection === "general"} />}>
        <form id="general-form" onSubmit={e => void saveGeneral(e)} className="space-y-2">
          <Row label="Platform Name"><Input value={siteName} onChange={e => setSiteName(e.target.value)} /></Row>
          <Row label="Logo Text"><Input value={logoText} onChange={e => setLogoText(e.target.value)} /></Row>
          <Row label="Site URL"><IconInput icon={Globe}><Input className="pl-9" value={websiteUrl} onChange={e => setWebsiteUrl(e.target.value)} /></IconInput></Row>
          <Row label="Support Contact"><IconInput icon={Mail}><Input className="pl-9" value={supportContact} onChange={e => setSupportContact(e.target.value)} /></IconInput></Row>
          <Row label="Policy Version"><Input value={policyVersion} onChange={e => setPolicyVersion(e.target.value)} /></Row>
          <Row label="Download PDF Link" htmlFor="general-pdf-url">
            <IconInput icon={FileText}>
              <Input
                id="general-pdf-url"
                className="pl-9"
                placeholder="https://example.com/fruitgo-guide.pdf"
                value={pdfUrl}
                onChange={e => setPdfUrl(e.target.value)}
              />
            </IconInput>
          </Row>
        </form>
      </Card>
      <Card title="Customer Support" icon={Headphones} art={<Headphones className="h-28 w-28 fill-primary/10 text-primary" strokeWidth={1.6} />} action={<SaveBtn form="support-form" busy={busySection === "support"} />}>
        <form id="support-form" onSubmit={e => void saveSupport(e)} className="space-y-2.5">
          <div className="rounded-xl bg-muted px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
            Shown live on the mobile <strong className="text-foreground">Customer Support</strong> page. Leave blank to hide a channel.
          </div>
          <Row label="WhatsApp ID">
            <IconInput icon={MessageCircle}>
              <Input aria-label="WhatsApp ID" className="pl-9" placeholder="+91 9876543210 or https://wa.me/..." value={supportWhatsapp} onChange={e => setSupportWhatsapp(e.target.value)} />
            </IconInput>
          </Row>
          <Row label="Telegram ID">
            <IconInput icon={Send}>
              <Input aria-label="Telegram ID" className="pl-9" placeholder="@FruitgoSupport or https://t.me/..." value={supportTelegram} onChange={e => setSupportTelegram(e.target.value)} />
            </IconInput>
          </Row>
        </form>
      </Card>
      <Card title="Community Group Popup" icon={Users} art={<Users className="h-28 w-28 fill-primary/10 text-primary" strokeWidth={1.6} />} action={<SaveBtn form="community-group-form" busy={busySection === "community"} />}>
        <form id="community-group-form" onSubmit={e => void saveCommunityGroup(e)} className="space-y-2.5">
          <div className="rounded-xl bg-muted px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
            Shown on Home only to users with at least one confirmed deposit. Leave blank to hide the popup.
          </div>
          <Row label="WhatsApp Group Link" htmlFor="community-whatsapp-group-url">
            <IconInput icon={MessageCircle}>
              <Input
                id="community-whatsapp-group-url"
                className="pl-9"
                placeholder="https://chat.whatsapp.com/..."
                value={whatsappGroupUrl}
                onChange={e => setWhatsappGroupUrl(e.target.value)}
              />
            </IconInput>
          </Row>
        </form>
      </Card>
      <Card title="Payment Gateway" icon={CreditCard} art={<img src={wallet.url} alt="" className="h-32 object-contain" />} action={<SaveBtn form="gateway-form" busy={busySection === "gateway"} />}>
        <form id="gateway-form" onSubmit={e => void saveGateway(e)} className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-1.5 text-[11px] font-semibold">
            <span>Gateway: <strong className="text-foreground">MXPay</strong> · Min Withdrawal: <strong className="text-foreground">₹{wdrForm.minimum || "100"}</strong></span>
            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-success"><Lock className="size-3" />AES-256-GCM Encrypted</span>
          </div>
          <Row label="Channel ID (chid)"><Input placeholder="Enter MXPay channel ID" value={mxpayChid} onChange={e => setMxpayChid(e.target.value)} /></Row>
          <Row label="Base URL"><IconInput icon={Globe}><Input className="pl-9" placeholder="https://mxpay.one" value={mxpayBaseUrl} onChange={e => setMxpayBaseUrl(e.target.value)} /></IconInput></Row>
          <Row label="MXPay API Key">
            <SecretField id="mxpay-api-key" value={mxpayApiKey} onChange={setMxpayApiKey} meta={secrets?.mxpay_api_key} busy={busySection === "gateway"} placeholder="Enter new MXPay API key" onReset={() => void clearSecret("gateway", "mxpay_api_key")} />
          </Row>
          <Row label="Webhook Token">
            <SecretField
              id="mxpay-webhook-token"
              value={mxpayWebhookToken}
              onChange={setMxpayWebhookToken}
              meta={secrets?.mxpay_webhook_token}
              busy={busySection === "gateway"}
              placeholder="Enter or generate webhook token"
              onReset={() => void clearSecret("gateway", "mxpay_webhook_token")}
              extraAction={
                <button type="button" onClick={() => setMxpayWebhookToken(randomHex48())} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                  <Sparkles className="size-3" />Generate
                </button>
              }
            />
          </Row>
        </form>
      </Card>
      <Card title="Withdrawal Settings" icon={ArrowDownToLine} art={<ArrowDownToLine className="h-24 w-24 text-primary" strokeWidth={1.6} />} action={<SaveBtn form="withdrawal-form" busy={busySection === "withdrawal"} />}>
        <form id="withdrawal-form" onSubmit={e => void saveWithdrawalSettings(e)}>
          <WithdrawalSettingsFields values={wdrForm} onChange={setWdrForm} idPrefix="settings-wdr" />
        </form>
      </Card>
      <Card title="SMS Gateway" icon={MessageSquare} art={<MessageSquare className="h-28 w-28 fill-primary/10 text-primary" strokeWidth={1.6} />} action={<SaveBtn form="sms-form" busy={busySection === "sms"} />}>
        <form id="sms-form" onSubmit={e => void saveSms(e)} className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-1.5 text-[11px] font-semibold">
            <span>OTP Delivery Provider</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-success"><Lock className="size-3" />API Key Encrypted</span>
          </div>
          <Row label="Provider">
            <select aria-label="SMS Provider" value={smsProvider} onChange={e => setSmsProvider(e.target.value === "blacksms" ? "blacksms" : "log")} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring">
              <option value="log">Log File (Testing / Sandbox)</option>
              <option value="blacksms">BlackSMS (Live OTP SMS)</option>
            </select>
          </Row>
          <Row label="BlackSMS API Key">
            <SecretField id="sms-api-key" value={smsApiKey} onChange={setSmsApiKey} meta={secrets?.sms_api_key} busy={busySection === "sms"} placeholder="Enter new BlackSMS API key" onReset={() => void clearSecret("sms", "sms_api_key")} />
          </Row>
          <Row label="Sender ID"><Input placeholder="e.g. FRUTGO" value={smsSenderId} onChange={e => setSmsSenderId(e.target.value)} /></Row>
          <Row label="SMS Route"><Input type="number" min={1} max={99} value={smsRoute} onChange={e => setSmsRoute(e.target.value)} /></Row>
        </form>
      </Card>
      <Card title="Security Settings" icon={ShieldCheck} art={<ShieldCheck className="h-28 w-28 fill-primary/15 text-primary" strokeWidth={1.6} />} action={<SaveBtn form="pw-form" busy={busySection === "pw"} label="Update" />}>
        <form id="pw-form" onSubmit={e => void changeAdminPw(e)} className="space-y-2">
          <Row label="Current Password"><IconInput icon={Lock}><Input className="pl-9" type="password" value={curPw} onChange={e => setCurPw(e.target.value)} /></IconInput></Row>
          <Row label="New Password"><IconInput icon={Lock}><Input className="pl-9" type="password" value={newPw} onChange={e => setNewPw(e.target.value)} /></IconInput></Row>
          <Row label="Confirm Password"><IconInput icon={Lock}><Input className="pl-9" type="password" value={confirmPw} onChange={e => setConfirmPw(e.target.value)} /></IconInput></Row>
        </form>
      </Card>
      <Card title="Other Settings" icon={Info2} art={<Server className="h-28 w-28 fill-primary/10 text-primary-deep" strokeWidth={1.6} />}>
        <div className="space-y-3">
          <Row label="Maintenance Mode"><span className="flex items-center gap-3 text-sm text-muted-foreground"><Switch disabled={real && (savingToggle || settQ.isPending || settQ.isError)} checked={maint} onCheckedChange={v => { if (real) void saveToggle("maintenance_mode", v); else { setMaint(v); toast(`Maintenance ${v ? "on" : "off"} (prototype)`); } }} />Enable maintenance mode</span></Row>
          <Row label="Registration"><span className="flex items-center gap-3 text-sm text-muted-foreground"><Switch disabled={real && (savingToggle || settQ.isPending || settQ.isError)} checked={regOpen} onCheckedChange={v => { if (real) void saveToggle("registration_open", v); else setRegOpen(v); }} />Allow new sign ups</span></Row>
          <Row label="Platform Status"><span className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-bold ${maint ? "bg-warning/20 text-orange" : "bg-success/15 text-success"}`}>{maint ? "Maintenance" : "Online"}</span></Row>
        </div>
      </Card>
    </div>
    {real && <Section title="Admin Activity Log" icon={History}>
      <Table empty={!logsQ.data?.items.length} head={["Date","Admin","Action","Target","IP"]}>{(logsQ.data?.items ?? []).map(l => <tr key={l.id}><td className="px-3 py-2 whitespace-nowrap">{fmtDate(l.date, true)}</td><td className="px-3 font-medium">{l.admin}</td><td className="px-3 font-mono text-xs">{l.action}</td><td className="px-3 text-xs text-muted-foreground">{l.targetType ? `${l.targetType}${l.targetId ? ` #${l.targetId}` : ""}` : "—"}</td><td className="px-3 text-xs text-muted-foreground">{l.ip}</td></tr>)}</Table>
      {logsQ.data && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>Total {logsQ.data.total} events</span><div className="flex items-center gap-1"><Button variant="outline" size="icon" className="h-8 w-8" disabled={logPage <= 1} onClick={() => setLogPage(p => p - 1)} aria-label="Previous"><ChevronLeft /></Button><span className="px-2">{logPage} / {logTotalPages}</span><Button variant="outline" size="icon" className="h-8 w-8" disabled={logPage >= logTotalPages} onClick={() => setLogPage(p => p + 1)} aria-label="Next"><ChevronRight /></Button></div></div>}
    </Section>}
  </>;
}

function SecretField({
  id,
  value,
  onChange,
  meta: secretMeta,
  placeholder,
  busy,
  onReset,
  extraAction,
}: {
  id: string;
  value: string;
  onChange: (val: string) => void;
  meta?: ApiAdminSecretMeta | undefined;
  placeholder: string;
  busy: boolean;
  onReset: () => void;
  extraAction?: ReactNode;
}) {
  const [show, setShow] = useState(false);
  const configured = secretMeta?.configured ?? false;
  const sourceLabel =
    secretMeta?.source === "database_encrypted"
      ? `Encrypted in DB (${secretMeta.masked})`
      : secretMeta?.source === "server_config"
        ? `From config.php (${secretMeta.masked})`
        : "Not configured";

  return (
    <div className="space-y-1">
      <div className="relative">
        <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
        <Input
          id={id}
          type={show ? "text" : "password"}
          className="pl-9 pr-9"
          placeholder={configured ? "Leave blank to keep saved key" : placeholder}
          value={value}
          onChange={e => onChange(e.target.value)}
          autoComplete="off"
        />
        <button
          type="button"
          onClick={() => setShow(v => !v)}
          aria-label={show ? `Hide ${id}` : `Show ${id}`}
          className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
        <span className={secretMeta?.source === "database_encrypted" ? "font-semibold text-success" : "text-muted-foreground"}>{sourceLabel}</span>
        <div className="flex items-center gap-2.5">
          {extraAction}
          {secretMeta?.source === "database_encrypted" && (
            <button type="button" disabled={busy} onClick={onReset} className="inline-flex items-center gap-1 font-semibold text-muted-foreground hover:text-destructive disabled:opacity-50">
              <RotateCcw className="size-3" />Reset to server default
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ title, icon: Icon, art, action, children }: { title: string; icon: LucideIcon; art: ReactNode; action?: ReactNode; children: ReactNode }) {
  return <section className="panel-card min-w-0 overflow-hidden p-0">
    <div className="flex flex-wrap items-center justify-between gap-2 bg-forest-gradient px-4 py-3 text-primary-foreground"><h2 className="flex min-w-0 items-center gap-2 text-base font-bold sm:gap-2.5 sm:text-lg"><Icon className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" strokeWidth={2.4} /><span className="truncate">{title}</span></h2>{action}</div>
    <div className="grid gap-4 p-4 sm:grid-cols-[150px_minmax(0,1fr)]"><div className="hidden place-items-center rounded-2xl bg-primary/5 sm:grid">{art}</div><div className="min-w-0">{children}</div></div>
  </section>;
}
function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) { return <div className="grid items-center gap-1 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3"><Label htmlFor={htmlFor} className="text-sm font-semibold">{label}</Label>{children}</div>; }
function IconInput({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) { return <div className="relative"><Icon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />{children}</div>; }
function SaveBtn({ form, busy, label = "Save Changes" }: { form: string; busy: boolean; label?: string }) { return <button type="submit" form={form} disabled={busy} className="flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground shadow-soft hover:bg-primary/90 disabled:opacity-60"><Save className="h-4 w-4" />{busy ? "Saving…" : label}</button>; }
