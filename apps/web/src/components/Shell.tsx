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
      <div className="cabin">
        <a href="#contenu" className="skip btn btn-go">
          Aller au contenu
        </a>
        <Header />
        <StatusNotice />
        <div id="contenu">{children}</div>
        <Footer />
      </div>
      <PanelHost />
      <Toasts />
    </StellarProvider>
  );
}
