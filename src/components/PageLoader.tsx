import { Loader2 } from 'lucide-react';

export const PageLoader = ({ message = 'A carregar...' }: { message?: string }) => (
  <div className="min-h-screen flex items-center justify-center bg-bg-color">
    <div className="flex flex-col items-center gap-4">
      <Loader2 size={48} className="animate-spin text-primary" />
      <p className="text-sm font-semibold text-text-muted">{message}</p>
    </div>
  </div>
);
