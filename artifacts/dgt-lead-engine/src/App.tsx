import { useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, useClerk } from "@clerk/react";
import { LocalAuthProvider, LocalCredentialsForm, Show, authMode } from "@/auth";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Redirect, Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/app/shell";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import Dashboard from "@/pages/dashboard";
import Business from "@/pages/business";
import Leads from "@/pages/leads";
import Review from "@/pages/review";
import Campaigns from "@/pages/campaigns";
import Settings from "@/pages/settings";
import Migration from "@/pages/migration";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;
}

if (authMode === "clerk" && !clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "hsl(176 54% 18%)",
    colorForeground: "hsl(178 42% 10%)",
    colorMutedForeground: "hsl(178 12% 36%)",
    colorDanger: "hsl(4 68% 44%)",
    colorBackground: "hsl(40 45% 98%)",
    colorInput: "hsl(38 35% 95%)",
    colorInputForeground: "hsl(178 42% 10%)",
    colorNeutral: "hsl(178 42% 10%)",
    fontFamily: "'Instrument Sans', system-ui, sans-serif",
    borderRadius: "0.625rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[hsl(40_45%_98%)] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[hsl(36_20%_84%)] shadow-[0_30px_60px_-30px_hsl(176_54%_18%/0.45)]",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "font-['Bricolage_Grotesque'] text-2xl font-extrabold text-[hsl(178_42%_10%)]",
    headerSubtitle: "text-[hsl(178_12%_36%)]",
    socialButtonsBlockButtonText: "text-[hsl(178_42%_10%)] font-medium",
    formFieldLabel: "text-[hsl(178_42%_10%)] font-semibold",
    footerActionLink: "text-[hsl(176_54%_18%)] font-semibold underline",
    footerActionText: "text-[hsl(178_12%_36%)]",
    dividerText: "text-[hsl(178_12%_36%)]",
    identityPreviewEditButton: "text-[hsl(176_54%_18%)]",
    formFieldSuccessText: "text-[hsl(176_54%_18%)]",
    alertText: "text-[hsl(178_42%_10%)]",
    logoBox: "h-12 justify-center",
    logoImage: "h-12 w-12",
    socialButtonsBlockButton: "border border-[hsl(36_18%_78%)] bg-[hsl(40_45%_98%)]",
    formButtonPrimary: "bg-[hsl(176_54%_18%)] text-[hsl(38_50%_96%)]",
    formFieldInput: "bg-[hsl(38_35%_95%)] border border-[hsl(36_18%_78%)] text-[hsl(178_42%_10%)]",
    footerAction: "justify-center",
    dividerLine: "bg-[hsl(36_20%_84%)]",
    alert: "border border-[hsl(4_68%_44%/0.4)] bg-[hsl(4_68%_44%/0.06)]",
    otpCodeFieldInput: "border border-[hsl(36_18%_78%)] text-[hsl(178_42%_10%)]",
    formFieldRow: "gap-3",
    main: "gap-5",
  },
};

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grain grid min-h-[100dvh] bg-background md:grid-cols-[1fr_1.1fr]">
      <div className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground md:flex">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-sidebar-foreground/60">DGT Lead Engine</p>
        <p className="font-display text-5xl font-extrabold leading-[0.95]">Fewer leads.<br />Every one<br /><span className="text-sidebar-primary">explained.</span></p>
        <p className="text-sm text-sidebar-foreground/60">New workspaces start empty. Nothing is ever sent without your approval.</p>
      </div>
      <div className="flex min-w-0 items-center justify-center px-4 py-10">{children}</div>
    </div>
  );
}

function SignInPage() {
  if (authMode === "local") return <AuthFrame><LocalCredentialsForm mode="sign-in" /></AuthFrame>;
  return <AuthFrame><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></AuthFrame>;
}

function SignUpPage() {
  if (authMode === "local") return <AuthFrame><LocalCredentialsForm mode="sign-up" /></AuthFrame>;
  return <AuthFrame><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></AuthFrame>;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) qc.clear();
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);
  return null;
}

function HomeRedirect() {
  return (
    <>
      <Show when="signed-in"><Redirect to="/dashboard" /></Show>
      <Show when="signed-out"><Home /></Show>
    </>
  );
}

function Protected(Page: ComponentType) {
  return function ProtectedPage() {
    const [loc] = useLocation();
    return (
      <>
        <Show when="signed-in"><AppShell><ErrorBoundary resetKey={loc}><Page /></ErrorBoundary></AppShell></Show>
        <Show when="signed-out"><Redirect to="/" /></Show>
      </>
    );
  };
}

const PDashboard = Protected(Dashboard);
const PBusiness = Protected(Business);
const PLeads = Protected(Leads);
const PReview = Protected(Review);
const PCampaigns = Protected(Campaigns);
const PSettings = Protected(Settings);
const PMigration = Protected(Migration);

function usePageMeta() {
  const [location] = useLocation();
  useEffect(() => {
    const page = location.split("/")[1];
    const labels: Record<string, string> = { dashboard: "Dashboard", business: "Business profile", leads: "Find leads", review: "Review queue", campaigns: "Campaign drafts", settings: "Workspace settings", migration: "Legacy import", "sign-in": "Sign in", "sign-up": "Create account" };
    document.title = labels[page] ? `${labels[page]} · DGT Lead Engine` : "DGT Lead Engine · Evidence-led prospect research";
    document.querySelector('meta[name="robots"]')?.setAttribute("content", !page ? "index, follow" : "noindex, nofollow");
  }, [location]);
}

function AppRoutes() {
  usePageMeta();
  return (
    <TooltipProvider>
      <Switch>
        <Route path="/" component={HomeRedirect} />
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <Route path="/dashboard" component={PDashboard} />
        <Route path="/business" component={PBusiness} />
        <Route path="/leads" component={PLeads} />
        <Route path="/review" component={PReview} />
        <Route path="/campaigns" component={PCampaigns} />
        <Route path="/settings" component={PSettings} />
        <Route path="/migration" component={PMigration} />
        <Route component={NotFound} />
      </Switch>
      <Toaster />
    </TooltipProvider>
  );
}

function LocalAuthApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <LocalAuthProvider><AppRoutes /></LocalAuthProvider>
    </QueryClientProvider>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Back to your research", subtitle: "Sign in to DGT Lead Engine" } },
        signUp: { start: { title: "Create your workspace", subtitle: "It starts empty — no invented data" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <AppRoutes />
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      {authMode === "local" ? <LocalAuthApp /> : <ClerkProviderWithRoutes />}
    </WouterRouter>
  );
}

export default App;
