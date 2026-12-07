import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { AppProvider, useApp } from "@/store/AppContext";
import PhoneFrame from "@/components/PhoneFrame";
import Login from "@/pages/Login";
import Gallery from "@/pages/Gallery";
import PieceDetail from "@/pages/PieceDetail";
import Claim from "@/pages/Claim";
import Profile from "@/pages/Profile";
import Admin from "@/pages/admin/Admin";
import AdminNew from "@/pages/admin/AdminNew";
import AdminLogin from "@/pages/admin/AdminLogin";

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useApp();
  if (!user) return <Navigate to="/login" replace />;
  return <PhoneFrame>{children}</PhoneFrame>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { admin } = useApp();
  if (!admin) return <Navigate to="/admin/login" replace />;
  return <PhoneFrame>{children}</PhoneFrame>;
}

export default function App() {
  return (
    <AppProvider>
      <Routes>
        <Route path="/login" element={<PhoneFrame><Login /></PhoneFrame>} />
        <Route path="/" element={<RequireAuth><Gallery /></RequireAuth>} />
        <Route path="/piece/:id" element={<RequireAuth><PieceDetail /></RequireAuth>} />
        <Route path="/claim" element={<RequireAuth><Claim /></RequireAuth>} />
        <Route path="/profile" element={<RequireAuth><Profile /></RequireAuth>} />
        <Route path="/admin/login" element={<PhoneFrame><AdminLogin /></PhoneFrame>} />
        <Route path="/admin" element={<RequireAdmin><Admin /></RequireAdmin>} />
        <Route path="/admin/new" element={<RequireAdmin><AdminNew /></RequireAdmin>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: "hsl(30 14% 9%)",
            border: "1px solid hsl(34 16% 20%)",
            color: "hsl(40 28% 89%)",
          },
        }}
      />
    </AppProvider>
  );
}
