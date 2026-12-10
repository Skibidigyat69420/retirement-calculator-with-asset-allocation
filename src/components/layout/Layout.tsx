import { useEffect, useRef, useState, type UIEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { MotionConfig, motion } from 'framer-motion';
import { LoaderCircle } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { MobileNav } from './MobileNav';
import { Footer } from './Footer';
import { WorkspaceContextBar } from './WorkspaceContextBar';
import { useCalculator } from '../../context/CalculatorContext';

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout = ({ children }: LayoutProps) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { isHouseholdLoading } = useCalculator();
  const columnRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Lift the top bar off the page once content scrolls beneath it.
  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const scrolled = event.currentTarget.scrollTop > 4;
    const column = columnRef.current;
    if (column && (column.dataset.scrolled === 'true') !== scrolled) column.dataset.scrolled = String(scrolled);
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    const frame = requestAnimationFrame(() => {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-canvas h-[100dvh] w-full overflow-hidden flex relative text-ink">
        <a href="#main-content" className="skip-to-content sr-only focus:not-sr-only">
          <span className="inline-flex items-center rounded-md bg-accent text-on-inkfill px-4 py-2.5 shadow-lg font-medium text-xs">
            Skip to main content
          </span>
        </a>
        <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

        <div ref={columnRef} className="app-column flex-1 flex flex-col min-w-0 h-[100dvh] overflow-hidden">
          <TopBar onMenuClick={() => setMobileOpen(true)} mobileOpen={mobileOpen} />
          <div ref={scrollRef} className={`relative flex flex-1 flex-col min-h-0 ${isHouseholdLoading ? 'overflow-hidden' : 'overflow-y-auto'}`} onScroll={onScroll} aria-busy={isHouseholdLoading}>
            <main
              id="main-content"
              tabIndex={-1}
              className="flex-1 w-full px-4 sm:px-6 lg:px-10 py-6 lg:py-8 pb-20 lg:pb-8"
            >
              <div className="max-w-[1440px] mx-auto w-full flex flex-col flex-1">
                <WorkspaceContextBar />
                {children}
              </div>
            </main>
            <Footer />
            {isHouseholdLoading && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16, ease: 'easeOut' }} className="absolute inset-0 z-20 bg-canvas" role="status" aria-live="polite">
                <div className="mx-auto flex w-full max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-10 lg:pt-8">
                  <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.04, ease: 'easeOut' }} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3.5 shadow-sm">
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-soft text-accent">
                      <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                    </span>
                    <span className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-ink">Opening household workspace</span>
                      <span className="text-xs text-muted">Loading the saved plan and household details…</span>
                    </span>
                  </motion.div>
                </div>
              </motion.div>
            )}
          </div>
        </div>

        <MobileNav />
      </div>
    </MotionConfig>
  );
};
