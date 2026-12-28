import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { lazy, Suspense } from "react";
import InstallPrompt from "@/components/InstallPrompt";
import { TestSiteBanner } from "@/components/TestSiteBanner";
import { IS_TEST_SITE, SIM_STORAGE_KEY } from "@/lib/env";
const Profile = lazy(() => import("./pages/Profile"));
const AdminDisputes = lazy(() => import("./pages/admin/AdminDisputes"));
const AdminAudit = lazy(() => import("./pages/admin/AdminAudit"));
const AdminSecurity = lazy(() => import("./pages/admin/AdminSecurity"));
const AdminTeam = lazy(() => import("./pages/admin/AdminTeam"));
const AdminNotes = lazy(() => import("./pages/admin/AdminNotes"));
const AdminWaitlist = lazy(() => import("./pages/admin/AdminWaitlist"));
const AdminOverview = lazy(() => import("./pages/admin/AdminOverview"));
const AdminIdentity = lazy(() => import("./pages/admin/AdminIdentity"));
const VerifyIdentity = lazy(() => import("./pages/VerifyIdentity"));
const PriceCalculator = lazy(() => import("./pages/PriceCalculator"));
const VerifyId = lazy(() => import("./pages/VerifyId"));
const Verify = lazy(() => import("./pages/Verify"));
const AgentHome = lazy(() => import("./pages/agent/AgentHome"));
const AgentParcel = lazy(() => import("./pages/agent/AgentParcel"));
const ParcelSlip = lazy(() => import("./pages/ParcelSlip"));
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { CallProvider } from "@/components/CallProvider";
import { PageTitle } from "@/components/PageTitle";
import { ScrollToTop } from "@/components/ScrollToTop";
const CallLink = lazy(() => import("./pages/CallLink"));
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
const AdminBookings = lazy(() => import("./pages/AdminBookings.tsx"));
const AdminFeedback = lazy(() => import("./pages/admin/AdminFeedback"));
const AdminPayments = lazy(() => import("./pages/admin/AdminPayments"));
const AdminFees = lazy(() => import("./pages/admin/AdminFees"));
import Login from "./pages/Login.tsx";
import Signup from "./pages/Signup.tsx";
const Welcome = lazy(() => import("./pages/Welcome"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
import { LegalGate } from "@/components/LegalGate";
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const TravelerHome = lazy(() => import("./pages/traveler/TravelerHome.tsx"));
const TravelerNewTrip = lazy(() => import("./pages/traveler/TravelerNewTrip.tsx"));
const TravelerRequests = lazy(() => import("./pages/traveler/TravelerRequests.tsx"));
const TravelerRequestDetail = lazy(() => import("./pages/traveler/TravelerRequestDetail.tsx"));
const TravelerEarnings = lazy(() => import("./pages/traveler/TravelerEarnings.tsx"));
const AdminMatch = lazy(() => import("./pages/admin/AdminMatch.tsx"));
const AdminVerifications = lazy(() => import("./pages/admin/AdminVerifications.tsx"));
const AdminPayouts = lazy(() => import("./pages/admin/AdminPayouts.tsx"));
const AdminTravelers = lazy(() => import("./pages/admin/AdminTravelers.tsx"));
const SenderRequests = lazy(() => import("./pages/sender/SenderRequests.tsx"));
const SenderRequestDetail = lazy(() => import("./pages/sender/SenderRequestDetail.tsx"));
const SenderNewRequest = lazy(() => import("./pages/sender/SenderNewRequest.tsx"));
const SenderBrowseTrips = lazy(() => import("./pages/sender/SenderBrowseTrips.tsx"));
const TravelerBrowseRequests = lazy(() => import("./pages/traveler/TravelerBrowseRequests.tsx"));

const queryClient = new QueryClient();
// Test site only: kept out of the real site's download.
const Simulator = lazy(() => import("./pages/Simulator"));

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      {!SIM_STORAGE_KEY && <InstallPrompt />}
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <CallProvider>
          <TestSiteBanner />
          <PageTitle />
          <ScrollToTop />
          <LegalGate>
          <Suspense fallback={<div className="min-h-screen bg-background flex items-center justify-center font-body text-sm text-muted-foreground" role="status">Loading...</div>}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/login" element={<Login />} />
            <Route
              path="/admin/payments"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminPayments />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/feedback"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminFeedback />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/fees"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminFees />
                </ProtectedRoute>
              }
            />
            <Route path="/signup" element={<Signup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/terms" element={<LegalPage doc="terms" />} />
            <Route path="/privacy" element={<LegalPage doc="privacy" />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route
              path="/admin/bookings"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminBookings />
                </ProtectedRoute>
              }
            />
            <Route path="/admin/identity" element={<ProtectedRoute requireRole="Admin"><AdminIdentity /></ProtectedRoute>} />
            <Route path="/welcome" element={<ProtectedRoute><Welcome /></ProtectedRoute>} />
            <Route path="/verify" element={<ProtectedRoute><Verify /></ProtectedRoute>} />
            <Route path="/verify-id" element={<ProtectedRoute><VerifyId /></ProtectedRoute>} />
            <Route path="/verify-identity" element={<ProtectedRoute><VerifyIdentity /></ProtectedRoute>} />
            <Route path="/admin/disputes" element={<ProtectedRoute requireRole="Admin"><AdminDisputes /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute requireRole="Admin"><AdminOverview /></ProtectedRoute>} />
            <Route path="/admin/team" element={<ProtectedRoute requireRole="Admin"><AdminTeam /></ProtectedRoute>} />
            <Route path="/admin/notes" element={<ProtectedRoute requireRole="Admin"><AdminNotes /></ProtectedRoute>} />
            <Route path="/admin/waitlist" element={<ProtectedRoute requireRole="Admin"><AdminWaitlist /></ProtectedRoute>} />
            <Route path="/admin/audit" element={<ProtectedRoute requireRole="Admin"><AdminAudit /></ProtectedRoute>} />
            <Route path="/admin/security" element={<ProtectedRoute requireRole="Admin" skipAdminGate><AdminSecurity /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            <Route path="/prices" element={<ProtectedRoute><PriceCalculator /></ProtectedRoute>} />
            <Route path="/call/:callId" element={<ProtectedRoute><CallLink /></ProtectedRoute>} />
            <Route path="/profile/:userId" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            <Route path="/agent" element={<ProtectedRoute><AgentHome /></ProtectedRoute>} />
            <Route path="/agent/parcels/:id" element={<ProtectedRoute><AgentParcel /></ProtectedRoute>} />
            <Route path="/slip/:id" element={<ProtectedRoute><ParcelSlip /></ProtectedRoute>} />
            <Route
              path="/traveler"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerHome />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/new-trip"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerNewTrip />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/trips/:id/edit"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerNewTrip />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/browse"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerBrowseRequests />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/requests"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerRequests />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/requests/:id"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerRequestDetail />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/match"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminMatch />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/verifications"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminVerifications />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/payouts"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminPayouts />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/travelers"
              element={
                <ProtectedRoute requireRole="Admin">
                  <AdminTravelers />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/verification"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <Navigate to="/verify-id" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="/traveler/earnings"
              element={
                <ProtectedRoute requireRole="Traveller">
                  <TravelerEarnings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/sender/trips"
              element={
                <ProtectedRoute requireRole="Sender">
                  <SenderBrowseTrips />
                </ProtectedRoute>
              }
            />
            <Route
              path="/sender/requests"
              element={
                <ProtectedRoute requireRole="Sender">
                  <SenderRequests />
                </ProtectedRoute>
              }
            />
            <Route
              path="/sender/requests/:id"
              element={
                <ProtectedRoute requireRole="Sender">
                  <SenderRequestDetail />
                </ProtectedRoute>
              }
            />
            <Route
              path="/sender/new-request"
              element={
                <ProtectedRoute requireRole="Sender">
                  <SenderNewRequest />
                </ProtectedRoute>
              }
            />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            {IS_TEST_SITE && (
              <Route path="/simulator" element={<Suspense fallback={null}><Simulator /></Suspense>} />
            )}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </LegalGate>
          </CallProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
