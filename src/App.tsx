import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationProvider } from './context/NotificationContext';
import { StyleProvider } from './context/StyleContext';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import { PageLoader } from './components/PageLoader';
import { pageAt, pages } from './pages/routes';
import { NewVersionNotice } from './components/NewVersionNotice';

const HomePage = lazy(() => pages.home());
const WorkPage = lazy(() => pages.work());
const LoginPage = lazy(() => pages.login());
const DocsPage = lazy(() => pages.docs());
const PainelPage = lazy(() => pages.painel());

// Começa já a descarregar a página pedida, em vez de esperar pela resposta da sessão. Se falhar, o `lazy` volta a pedir e mostra o erro.
const first = pageAt(window.location.pathname);
if (first) pages[first]().catch(() => {});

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
