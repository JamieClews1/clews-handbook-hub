import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "./hooks/useAuth";
import { StaffRoute } from "./components/StaffRoute";
import { AppLayout } from "./components/AppLayout";
import LandingPage from "./pages/LandingPage";
import Index from "./pages/Index";
import HelpPage from "./pages/HelpPage";
import HandbookPage from "./pages/HandbookPage";
import RAMSPage from "./pages/RAMSPage";
import RAMSReviewPage from "./pages/RAMSReviewPage";
import SiteInductionsPage from "./pages/SiteInductionsPage";
import FireSafetyPage from "./pages/FireSafetyPage";
import HealthSafetyDashboardPage from "./pages/HealthSafetyDashboardPage";
import CoshhPage from "./pages/CoshhPage";
import WalkAroundChecksPage from "./pages/WalkAroundChecksPage";
import WalkAroundCheckPage from "./pages/WalkAroundCheckPage";
import WalkAroundJobsPage from "./pages/WalkAroundJobsPage";
import HSDocumentDetailPage from "./pages/HSDocumentDetailPage";
import RAMSDetailPage from "./pages/RAMSDetailPage";
import ToolboxTalksPage from "./pages/ToolboxTalksPage";
import ToolboxTalkDetailPage from "./pages/ToolboxTalkDetailPage";
import { TbtLayout } from "./components/tbt/TbtLayout";
import TbtRunSessionPage from "./pages/tbt/TbtRunSessionPage";
import TbtDashboardPage from "./pages/tbt/TbtDashboardPage";
import TbtStudioPage from "./pages/tbt/TbtStudioPage";
import TbtBankPage from "./pages/tbt/TbtBankPage";
import TbtIdeasPage from "./pages/tbt/TbtIdeasPage";
import TbtSessionsPage from "./pages/tbt/TbtSessionsPage";
import TbtLawPage from "./pages/tbt/TbtLawPage";
import TbtStandardPage from "./pages/tbt/TbtStandardPage";
import TbtReconciliationPage from "./pages/tbt/TbtReconciliationPage";
import TbtMyTalksPage from "./pages/tbt/TbtMyTalksPage";
import TbtSignPage from "./pages/tbt/TbtSignPage";
import ContactPage from "./pages/ContactPage";
import AuthPage from "./pages/AuthPage";
import OAuthConsent from "./pages/OAuthConsent";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import AdminPage from "./pages/AdminPage";
import AdminUsersPage from "./pages/AdminUsersPage";
import AdminCustomersPage from "./pages/AdminCustomersPage";
import AdminSettingsPage from "./pages/AdminSettingsPage";
import AdminQuestionnairesPage from "./pages/AdminQuestionnairesPage";
import AdminDriverAppPage from "./pages/AdminDriverAppPage";
import AdminAppsPage from "./pages/AdminAppsPage";
import MyProfilePage from "./pages/MyProfilePage";
import MassSignOffPage from "./pages/MassSignOffPage";
import DutyOfCarePage from "./pages/DutyOfCarePage";
import PoliciesPage from "./pages/PoliciesPage";
import SiteReportsPage from "./pages/SiteReportsPage";
import OnePortalPage from "./pages/OnePortalPage";
import AssistantPage from "./pages/AssistantPage";
import AIAssistantPage from "./pages/AIAssistantPage";
import LoadReportsPage from "./pages/LoadReportsPage";
import ContainerLoadsPage from "./pages/ContainerLoadsPage";
import PartnerQuestionnairePage from "./pages/PartnerQuestionnairePage";
import CreditApplicationPage from "./pages/CreditApplicationPage";
import DataUploadsPage from "./pages/DataUploadsPage";
import PerformanceHubPage from "./pages/PerformanceHubPage";
import PdaUploadsPage from "./pages/PdaUploadsPage";
import PodsPage from "./pages/PodsPage";
import PerformanceHubReportsPage from "./pages/PerformanceHubReportsPage";
import WasteKPIsPage from "./pages/WasteKPIsPage";
import InsightsRecoveryPage from "./pages/InsightsRecoveryPage";
import InsightsSettingsPage from "./pages/InsightsSettingsPage";
import LiveJobsPage from "./pages/LiveJobsPage";
import RentalsPage from "./pages/RentalsPage";
import PricingCheckerPage from "./pages/PricingCheckerPage";
import PermitsPage from "./pages/PermitsPage";
import RebateValuesPage from "./pages/RebateValuesPage";
import CustomerReportingPage from "./pages/CustomerReportingPage";
import CustomerPortalPage from "./pages/CustomerPortalPage";
import ReconomyPortalPage from "./pages/ReconomyPortalPage";
import NearMissReportPage from "./pages/NearMissReportPage";
import NearMissPage from "./pages/NearMissPage";
import StaciReportsPage from "./pages/StaciReportsPage";
import ColasRailPage from "./pages/ColasRailPage";
import ContaminationsPage from "./pages/ContaminationsPage";
import StockCheckPage from "./pages/StockCheckPage";
import StockTakePage from "./pages/StockTakePage";
import OfficeDriverToolPage from "./pages/OfficeDriverToolPage";
import RouteOnePage from "./pages/RouteOnePage";
import WeighOnePage from "./pages/WeighOnePage";
import OfficeAppPage from "./pages/OfficeAppPage";
import { startOfficeSessionSync } from "@/lib/office-app-session";
import DigitalWasteTrackingPage from "./pages/DigitalWasteTrackingPage";
import DriverAppPage from "./pages/DriverAppPage";
import BanksmanAppPage from "./pages/BanksmanAppPage";
import MetalsYardPage from "./pages/MetalsYardPage";
import MetalsPage from "./pages/MetalsPage";
import ProjectionsPage from "./pages/ProjectionsPage";
import FuelSurchargesPage from "./pages/FuelSurchargesPage";
import DiaryPage from "./pages/DiaryPage";
import BookingsPage from "./pages/BookingsPage";
import PublicBookingPage from "./pages/PublicBookingPage";
import WeightChecksPage from "./pages/WeightChecksPage";
import PublicInventoryPage from "./pages/PublicInventoryPage";
import PublicInductionPage from "./pages/PublicInductionPage";
import PublicToolboxTalkPage from "./pages/PublicToolboxTalkPage";
import OrdersPortalPage from "./pages/OrdersPortalPage";
import WeighOnePricingPage from "./pages/WeighOnePricingPage";
import CRMPage from "./pages/CRMPage";
import MailboxCallbackPage from "./pages/MailboxCallbackPage";
import PricingPage from "./pages/PricingPage";
import FinancePage from "./pages/FinancePage";
import CompanyProfitLossPage from "./pages/CompanyProfitLossPage";
import PayrollPage from "./pages/PayrollPage";
import PoChecksPage from "./pages/PoChecksPage";

import NotFound from "./pages/NotFound";
import { initLoadReportsAppScope, isLoadReportsAppMode, loadReportsAppAllows, LOAD_REPORTS_APP_PATH } from "@/lib/load-reports-app";

const queryClient = new QueryClient();

/** Wraps children in StaffRoute + AppLayout */
startOfficeSessionSync();
initLoadReportsAppScope();

/** The installed Load Reports app may only show Load Reports screens and sign-in. */
const LoadReportsAppGuard = ({ children }: { children: React.ReactNode }) => {
  const { pathname } = useLocation();
  if (isLoadReportsAppMode() && !loadReportsAppAllows(pathname)) {
    return <Navigate to={LOAD_REPORTS_APP_PATH} replace />;
  }
  return <>{children}</>;
};

const Staff = ({ children }: { children: React.ReactNode }) => (
  <StaffRoute>
    <AppLayout>{children}</AppLayout>
  </StaffRoute>
);

/** Old /crm bookmarks and links land on the renamed Inbox, keeping any query params. */
const RedirectToInbox = () => {
  const { search } = useLocation();
  return <Navigate to={`/inbox${search}`} replace />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <LoadReportsAppGuard>
          <Routes>
            {/* Public routes */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
            <Route path="/partner-questionnaire/:shareToken" element={<PartnerQuestionnairePage />} />
            <Route path="/nearmissreport" element={<NearMissReportPage />} />
            <Route path="/credit-application/:shareToken" element={<CreditApplicationPage />} />
            <Route path="/driver" element={<DriverAppPage />} />
            <Route path="/banksman" element={<BanksmanAppPage />} />
            <Route path="/metals-yard" element={<MetalsYardPage />} />
            <Route path="/office" element={<OfficeAppPage />} />
            <Route path="/book" element={<PublicBookingPage />} />
            <Route path="/weightchecks" element={<WeightChecksPage />} />
            <Route path="/Weightchecks" element={<WeightChecksPage />} />
            <Route path="/inventory/:token" element={<PublicInventoryPage />} />
            <Route path="/induction/:token" element={<PublicInductionPage />} />
            <Route path="/talk/:token" element={<PublicToolboxTalkPage />} />
            <Route path="/orders" element={<OrdersPortalPage />} />
            <Route path="/orders/:token" element={<OrdersPortalPage />} />

            {/* Customer portal — accessible to all authenticated users */}
            <Route path="/my-portal" element={<CustomerPortalPage />} />
            <Route path="/reconomy-portal" element={<ReconomyPortalPage />} />
            <Route path="/ReconomyPortal" element={<ReconomyPortalPage />} />

            {/* Staff-only routes with sidebar layout */}
            <Route path="/portal" element={<Staff><Index /></Staff>} />
            <Route path="/metals" element={<Staff><MetalsPage /></Staff>} />
            <Route path="/help" element={<Staff><HelpPage /></Staff>} />
            <Route path="/assistant" element={<Staff><AssistantPage /></Staff>} />
            <Route path="/Assistant" element={<Staff><AssistantPage /></Staff>} />
            <Route path="/ai-assistant" element={<Staff><AIAssistantPage /></Staff>} />
            <Route path="/ai-assistant/:conversationId" element={<Staff><AIAssistantPage /></Staff>} />
            <Route path="/handbook" element={<AppLayout><HandbookPage /></AppLayout>} />
            <Route path="/rams" element={<Staff><RAMSPage /></Staff>} />
            <Route path="/rams/review" element={<Staff><RAMSReviewPage /></Staff>} />
            <Route path="/rams/:id" element={<Staff><RAMSDetailPage /></Staff>} />
            <Route path="/toolbox-talks" element={<Staff><ToolboxTalksPage /></Staff>} />
            <Route path="/toolbox-talks/:id" element={<Staff><ToolboxTalkDetailPage /></Staff>} />
            {/* Rebuilt Toolbox Talks module (brief Dec 2026). Today's pages above stay until the switch-over. */}
            <Route element={<Staff><TbtLayout /></Staff>}>
              <Route path="/toolbox-talks/dashboard" element={<TbtDashboardPage />} />
              <Route path="/toolbox-talks/studio" element={<TbtStudioPage />} />
              <Route path="/toolbox-talks/studio/:talkId" element={<TbtStudioPage />} />
              <Route path="/toolbox-talks/bank" element={<TbtBankPage />} />
              <Route path="/toolbox-talks/ideas" element={<TbtIdeasPage />} />
              <Route path="/toolbox-talks/sessions" element={<TbtSessionsPage />} />
              <Route path="/toolbox-talks/law" element={<TbtLawPage />} />
              <Route path="/toolbox-talks/standard" element={<TbtStandardPage />} />
              <Route path="/toolbox-talks/reconciliation" element={<TbtReconciliationPage />} />
            </Route>
            <Route path="/toolbox-talks/my" element={<Staff><TbtMyTalksPage /></Staff>} />
            <Route path="/toolbox-talks/read/:talkId" element={<Staff><TbtSignPage /></Staff>} />
            <Route path="/toolbox-talks/sessions/:sessionId/run" element={<StaffRoute><TbtRunSessionPage /></StaffRoute>} />
            <Route path="/contact" element={<Staff><ContactPage /></Staff>} />
            <Route path="/admin" element={<Staff><AdminPage /></Staff>} />
            <Route path="/admin/handbook" element={<Staff><Navigate to="/handbook?view=edit" replace /></Staff>} />
            <Route path="/admin/rams" element={<Staff><Navigate to="/rams?view=manage" replace /></Staff>} />
            <Route path="/admin/toolbox-talks" element={<Staff><Navigate to="/toolbox-talks?view=manage" replace /></Staff>} />
            <Route path="/admin/users" element={<Staff><AdminUsersPage /></Staff>} />
            <Route path="/admin/customers" element={<Staff><AdminCustomersPage /></Staff>} />
            <Route path="/admin/settings" element={<Staff><AdminSettingsPage /></Staff>} />
            <Route path="/admin/questionnaires" element={<Staff><AdminQuestionnairesPage /></Staff>} />
            <Route path="/admin/driver-app" element={<Staff><AdminDriverAppPage /></Staff>} />
            <Route path="/admin/apps" element={<Staff><AdminAppsPage /></Staff>} />
            <Route path="/my-profile" element={<Staff><MyProfilePage /></Staff>} />
            <Route path="/mass-sign-off" element={<Staff><MassSignOffPage /></Staff>} />
            <Route path="/duty-of-care" element={<Staff><DutyOfCarePage /></Staff>} />
            <Route path="/near-miss" element={<Staff><NearMissPage /></Staff>} />
            <Route path="/site-inductions" element={<Staff><SiteInductionsPage /></Staff>} />
            <Route path="/fire-safety" element={<Staff><FireSafetyPage /></Staff>} />
            <Route path="/health-safety" element={<Staff><HealthSafetyDashboardPage /></Staff>} />
            <Route path="/coshh" element={<Staff><CoshhPage /></Staff>} />
            <Route path="/walk-around-checks" element={<Staff><WalkAroundChecksPage /></Staff>} />
            <Route path="/walk-around-checks/jobs" element={<Staff><WalkAroundJobsPage /></Staff>} />
            <Route path="/walk-around-checks/:id" element={<Staff><WalkAroundCheckPage /></Staff>} />
            <Route path="/health-safety/documents/:id" element={<Staff><HSDocumentDetailPage /></Staff>} />
            <Route path="/policies" element={<Staff><PoliciesPage /></Staff>} />
            <Route path="/site-reports" element={<Staff><SiteReportsPage /></Staff>} />
            <Route path="/one-portal" element={<Staff><OnePortalPage /></Staff>} />
            <Route path="/load-reports" element={<Staff><LoadReportsPage /></Staff>} />
            <Route path="/container-loads" element={<Staff><ContainerLoadsPage /></Staff>} />
            <Route path="/performance-hub" element={<Staff><PerformanceHubPage /></Staff>} />
            <Route path="/performance-hub/reports" element={<Staff><PerformanceHubReportsPage /></Staff>} />
            <Route path="/performance-hub/waste-kpis" element={<Staff><WasteKPIsPage /></Staff>} />
            <Route path="/performance-hub/recovery" element={<Staff><InsightsRecoveryPage /></Staff>} />
            <Route path="/performance-hub/insights-settings" element={<Staff><InsightsSettingsPage /></Staff>} />
            <Route path="/performance-hub/data" element={<Staff><DataUploadsPage /></Staff>} />
            <Route path="/performance-hub/pda-uploads" element={<Staff><PdaUploadsPage /></Staff>} />
            <Route path="/pods" element={<Staff><PodsPage /></Staff>} />
            <Route path="/data-uploads/pods" element={<Navigate to="/pods" replace />} />

            <Route path="/performance-hub/live-jobs" element={<Staff><LiveJobsPage /></Staff>} />
            <Route path="/performance-hub/rentals" element={<Staff><RentalsPage /></Staff>} />
            <Route path="/pricing-checker" element={<Staff><PricingCheckerPage /></Staff>} />
            <Route path="/permits" element={<Staff><PermitsPage /></Staff>} />
            <Route path="/data-hub/uploads" element={<Staff><DataUploadsPage /></Staff>} />
            <Route path="/rebate-values" element={<Staff><RebateValuesPage /></Staff>} />
            <Route path="/customer-reporting" element={<Staff><CustomerReportingPage /></Staff>} />
            <Route path="/po-checks" element={<Staff><PoChecksPage /></Staff>} />
            <Route path="/staci-reports" element={<Staff><StaciReportsPage /></Staff>} />
            <Route path="/colas-rail" element={<Staff><ColasRailPage /></Staff>} />
            <Route path="/colas-rail/:tab" element={<Staff><ColasRailPage /></Staff>} />
            <Route path="/performance-hub/contaminations" element={<Staff><ContaminationsPage /></Staff>} />
            <Route path="/performance-hub/stock-check" element={<Staff><StockCheckPage /></Staff>} />
            <Route path="/performance-hub/stock-check/tally" element={<Staff><StockTakePage /></Staff>} />
            <Route path="/office/skip-tracker" element={<Staff><OfficeDriverToolPage tool="skip-tracker" /></Staff>} />
            <Route path="/office/contaminations" element={<Staff><OfficeDriverToolPage tool="contaminations" /></Staff>} />
            <Route path="/route-one" element={<Staff><RouteOnePage /></Staff>} />
            <Route path="/weigh-one/pricing" element={<Staff><WeighOnePricingPage /></Staff>} />
            <Route path="/weigh-one" element={<Staff><WeighOnePage /></Staff>} />
            <Route path="/digital-waste-tracking" element={<Staff><DigitalWasteTrackingPage /></Staff>} />
            <Route path="/performance-hub/projections" element={<Staff><ProjectionsPage /></Staff>} />
            <Route path="/performance-hub/fuel-surcharges" element={<Staff><FuelSurchargesPage /></Staff>} />
            <Route path="/diary" element={<Staff><DiaryPage /></Staff>} />
            <Route path="/bookings" element={<Staff><BookingsPage /></Staff>} />
            <Route path="/inbox" element={<Staff><CRMPage /></Staff>} />
            <Route path="/crm" element={<RedirectToInbox />} />
            <Route path="/crm/mailbox-callback" element={<MailboxCallbackPage />} />
            <Route path="/pricing" element={<Staff><PricingPage /></Staff>} />
            <Route path="/pricing/builder" element={<Navigate to="/pricing" replace />} />
            <Route path="/admin/pricing" element={<Staff><Navigate to="/pricing?tab=cms" replace /></Staff>} />
            <Route path="/finance" element={<Staff><FinancePage /></Staff>} />
            <Route path="/finance/company-pl" element={<Staff><CompanyProfitLossPage /></Staff>} />
            <Route path="/payroll" element={<Staff><PayrollPage /></Staff>} />

            {/* Catch-all */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </LoadReportsAppGuard>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
