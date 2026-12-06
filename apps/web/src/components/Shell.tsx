'use client';

import type { ReactNode } from 'react';
import { Footer } from './Footer';
import { Header } from './Header';
import { PanelHost } from './PanelHost';
import { StatusNotice } from './StatusNotice';
import { StellarProvider } from './StellarProvider';
import { Toasts } from './Toasts';

export function Shell({ children }: { children: ReactNode }) {
  return (
    <StellarProvider>
      <div className="flex min-h-dvh flex-col">
        <a
          href="#contenu"
          className="btn btn-banana sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50"
        >
          Aller au contenu
        </a>
        <Header />
        <StatusNotice />
        <div id="contenu" className="flex flex-1 flex-col">
          {children}
        </div>
        <Footer />
      </div>
      <PanelHost />
      <Toasts />
    </StellarProvider>
  );
}
