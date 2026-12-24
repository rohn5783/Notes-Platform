import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./context/useAuth";
import { getPublicConfig } from "./api/publicConfig";
import Login from "./pages/Login/Login";
import Register from "./pages/Register/Register";
import ForgotPassword from "./pages/ForgotPassword/ForgotPassword";
import ResetPassword from "./pages/ResetPassword/ResetPassword";
import SellerLayout from "./pages/SellerDashboard/SellerLayout";
import SellerOverview from "./pages/SellerDashboard/SellerOverview";
import SellerNotes from "./pages/SellerDashboard/SellerNotes";
import SellerOrders from "./pages/SellerDashboard/SellerOrders";
import SellerPayments from "./pages/SellerDashboard/SellerPayments";
import SellerSettings from "./pages/SellerDashboard/SellerSettings";
import BuyerLayout from "./pages/BuyerDashboard/BuyerLayout";
import BuyerOverview from "./pages/BuyerDashboard/BuyerOverview";
import BuyerNotes from "./pages/BuyerDashboard/BuyerNotes";
import BuyerPurchaseHistory from "./pages/BuyerDashboard/BuyerPurchaseHistory";
import BuyerSettings from "./pages/BuyerDashboard/BuyerSettings";
import BuyerSupport from "./pages/BuyerDashboard/BuyerSupport";
import NoteReaderPage from "./pages/BuyerDashboard/NoteReaderPage";
import WhatsAppSupportWidget from "./components/WhatsAppSupportWidget";
import VerifyEmail from "./pages/VerifyEmail/VerifyEmail";

function PrivateRoute({ children, role }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (role === "seller" && user.role !== "seller")
    return <Navigate to="/" replace />;
  if (role === "buyer" && user.role === "seller")
    return <Navigate to="/seller" replace />;
  return children;
}

function GuestRoute({ children }) {
  const { user } = useAuth();
  return user ? (
    <Navigate to={user.role === "seller" ? "/seller" : "/"} replace />
  ) : (
    children
  );
}

function ConditionalWhatsAppWidget({ phoneNumber }) {
  const { pathname } = useLocation();
  const isReaderRoute = /^\/buyer\/notes\/[^/]+\/(read|demo)\/?$/.test(pathname);
  if (isReaderRoute) return null;
  return <WhatsAppSupportWidget phoneNumber={phoneNumber} />;
}

export default function App() {
  const fallbackWhatsappPhone = import.meta.env.VITE_WHATSAPP_SUPPORT_PHONE || "";
  const [whatsappSupportPhone, setWhatsappSupportPhone] = useState(fallbackWhatsappPhone);
  const [googleClientId, setGoogleClientId] = useState(null);

  useEffect(() => {
    let active = true;
    let retryTimer;
    let retryDelay = 1000;
    const fallbackGoogleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
    const fallbackPhone = import.meta.env.VITE_WHATSAPP_SUPPORT_PHONE || "";

    async function loadPublicConfig() {
      try {
        const config = await getPublicConfig();
        if (!active) return;

        setWhatsappSupportPhone(config.whatsappSupportPhone || fallbackPhone);
        const clientId = config.googleClientId || fallbackGoogleClientId;
        setGoogleClientId(clientId);

        // Keep checking if the API is reachable but its runtime config is still
        // empty, for example while a backend restart or deployment is underway.
        if (!clientId) scheduleRetry();
      } catch {
        if (!active) return;

        setWhatsappSupportPhone(fallbackPhone);
        // null means "still loading". Do not turn a temporary API/proxy error
        // into the misleading permanent "client ID not configured" message.
        setGoogleClientId(fallbackGoogleClientId || null);
        scheduleRetry();
      }
    }

    function scheduleRetry() {
      if (!active) return;
      retryTimer = window.setTimeout(loadPublicConfig, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    }

    void loadPublicConfig();

    return () => {
      active = false;
      window.clearTimeout(retryTimer);
    };
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            <PrivateRoute role="buyer">
              <BuyerLayout />
            </PrivateRoute>
          }
        >
          <Route index element={<BuyerOverview />} />
          <Route path="buyer/notes" element={<BuyerNotes />} />
          <Route path="buyer/purchases" element={<BuyerPurchaseHistory />} />
          <Route path="buyer/support" element={<BuyerSupport whatsappSupportPhone={whatsappSupportPhone} />} />
          <Route path="buyer/settings" element={<BuyerSettings />} />
        </Route>
        <Route
          path="/seller"
          element={
            <PrivateRoute role="seller">
              <SellerLayout />
            </PrivateRoute>
          }
        >
          <Route index element={<SellerOverview />} />
          <Route path="notes" element={<SellerNotes />} />
          <Route path="orders" element={<SellerOrders />} />
          <Route path="payments" element={<SellerPayments />} />
          <Route path="settings" element={<SellerSettings whatsappSupportPhone={whatsappSupportPhone} />} />
        </Route>
        <Route
          path="/login"
          element={
            <GuestRoute>
              <Login googleClientId={googleClientId} />
            </GuestRoute>
          }
        />
        <Route
          path="/register"
          element={
            <GuestRoute>
              <Register googleClientId={googleClientId} />
            </GuestRoute>
          }
        />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route
          path="/forgot-password"
          element={
            <GuestRoute>
              <ForgotPassword />
            </GuestRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            <GuestRoute>
              <ResetPassword />
            </GuestRoute>
          }
        />
        <Route
          path="/buyer/notes/:noteId/read"
          element={
            <PrivateRoute role="buyer">
              <NoteReaderPage mode="full" />
            </PrivateRoute>
          }
        />
        <Route
          path="/buyer/notes/:noteId/demo"
          element={
            <PrivateRoute role="buyer">
              <NoteReaderPage mode="demo" />
            </PrivateRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ConditionalWhatsAppWidget phoneNumber={whatsappSupportPhone} />
    </BrowserRouter>
  );
}
