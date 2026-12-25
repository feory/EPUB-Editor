import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationProvider } from './context/NotificationContext';
import { StyleProvider } from './context/StyleContext';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import { PageLoader } from './components/PageLoader';
import { NewVersionNotice } from './components/NewVersionNotice';

const HomePage  = lazy(() => import('./pages/HomePage').then(m => ({ default: m.HomePage })));
const WorkPage  = lazy(() => import('./pages/WorkPage').then(m => ({ default: m.WorkPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })));
const DocsPage = lazy(() => import('./pages/DocsPage').then(m => ({ default: m.DocsPage })));
const PainelPage = lazy(() => import('./pages/PainelPage').then(m => ({ default: m.PainelPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 1,
    },
  },
});

function App() {
  return (
    <>
      {/* Fora do ErrorBoundary: explica também o erro de um ficheiro que já não existe. */}
      <NewVersionNotice />
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <StyleProvider>
              <NotificationProvider>
                <BrowserRouter>
                  <Suspense fallback={<PageLoader />}>
                    <Routes>
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/" element={
                        <ProtectedRoute><HomePage /></ProtectedRoute>
                      } />
                      <Route path="/work/:isbn" element={
                        <ProtectedRoute><WorkPage /></ProtectedRoute>
                      } />
                      <Route path="/documentacao" element={
                        <ProtectedRoute><DocsPage /></ProtectedRoute>
                      } />
                      <Route path="/painel" element={
                        <ProtectedRoute adminOnly><PainelPage /></ProtectedRoute>
                      } />
                    </Routes>
                  </Suspense>
                </BrowserRouter>
              </NotificationProvider>
            </StyleProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </>
  );
}

export default App;
