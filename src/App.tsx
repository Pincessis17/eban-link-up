import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { lazy, Suspense } from "react";
import InstallPrompt from "@/components/InstallPrompt";
import { TestSiteBanner } from "@/components/TestSiteBanner";
import { IS_TEST_SITE, SIM_STORAGE_KEY } from "@/lib/env";
import Profile from "./pages/Profile";
import AdminDisputes from "./pages/admin/AdminDisputes";
import AdminAudit from "./pages/admin/AdminAudit";
import AdminSecurity from "./pages/admin/AdminSecurity";
import AdminExtraBags from "./pages/admin/AdminExtraBags";
import AdminIdentity from "./pages/admin/AdminIdentity";
import VerifyIdentity from "./pages/VerifyIdentity";
import VerifyId from "./pages/VerifyId";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { CallProvider } from "@/components/CallProvider";
import CallLink from "./pages/CallLink";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import AdminBookings from "./pages/AdminBookings.tsx";
import AdminFeedback from "./pages/admin/AdminFeedback";
import AdminPayments from "./pages/admin/AdminPayments";
import AdminFees from "./pages/admin/AdminFees";
import Login from "./pages/Login.tsx";
import Signup from "./pages/Signup.tsx";
import ForgotPassword from "./pages/ForgotPassword";
import LegalPage from "./pages/LegalPage";
import { LegalGate } from "@/components/LegalGate";
import ResetPassword from "./pages/ResetPassword";
import TravelerHome from "./pages/traveler/TravelerHome.tsx";
import TravelerNewTrip from "./pages/traveler/TravelerNewTrip.tsx";
import TravelerRequests from "./pages/traveler/TravelerRequests.tsx";
import TravelerRequestDetail from "./pages/traveler/TravelerRequestDetail.tsx";
import TravelerEarnings from "./pages/traveler/TravelerEarnings.tsx";
import AdminMatch from "./pages/admin/AdminMatch.tsx";
import AdminVerifications from "./pages/admin/AdminVerifications.tsx";
import AdminPayouts from "./pages/admin/AdminPayouts.tsx";
import AdminTravelers from "./pages/admin/AdminTravelers.tsx";
import SenderRequests from "./pages/sender/SenderRequests.tsx";
import SenderRequestDetail from "./pages/sender/SenderRequestDetail.tsx";
import SenderNewRequest from "./pages/sender/SenderNewRequest.tsx";
import SenderBrowseTrips from "./pages/sender/SenderBrowseTrips.tsx";
import TravelerBrowseRequests from "./pages/traveler/TravelerBrowseRequests.tsx";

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
          <LegalGate>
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
            <Route path="/verify-id" element={<ProtectedRoute><VerifyId /></ProtectedRoute>} />
            <Route path="/verify-identity" element={<ProtectedRoute><VerifyIdentity /></ProtectedRoute>} />
            <Route path="/admin/extra-bags" element={<ProtectedRoute requireRole="Admin"><AdminExtraBags /></ProtectedRoute>} />
            <Route path="/admin/disputes" element={<ProtectedRoute requireRole="Admin"><AdminDisputes /></ProtectedRoute>} />
            <Route path="/admin/audit" element={<ProtectedRoute requireRole="Admin"><AdminAudit /></ProtectedRoute>} />
            <Route path="/admin/security" element={<ProtectedRoute requireRole="Admin" skipAdminGate><AdminSecurity /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            <Route path="/call/:callId" element={<ProtectedRoute><CallLink /></ProtectedRoute>} />
            <Route path="/profile/:userId" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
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
          </LegalGate>
          </CallProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
