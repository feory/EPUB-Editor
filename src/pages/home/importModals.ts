import { lazy } from 'react';

// A importação só se descarrega quando se usa.
export const EpubMappingModal = lazy(() => import('../EpubMappingModal').then(m => ({ default: m.EpubMappingModal })));
export const IndesignImportModal = lazy(() => import('../IndesignImportModal').then(m => ({ default: m.IndesignImportModal })));
