import { type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { SERVER_DOWN, useAuth } from '../context/AuthContext';
import { PageLoader } from './PageLoader';

interface ProtectedRouteProps {
  children: ReactNode;
  adminOnly?: boolean;
}

export function ProtectedRoute({ children, adminOnly = false }: ProtectedRouteProps) {
  const { user, isLoading, serverDown } = useAuth();
  const { pathname, search } = useLocation();

  if (isLoading) return <PageLoader message={serverDown ? SERVER_DOWN : undefined} />;
  if (!user) return <Navigate to="/login" replace state={{ from: pathname + search }} />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" replace />;

  return <>{children}</>;
}
