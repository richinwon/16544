import React from 'react';
import { useApp } from './context/AppContext';
import { Screen0Register } from './components/Screen0Register';
import { Screen1Dashboard } from './components/Screen1Dashboard';
import { Screen2Camera } from './components/Screen2Camera';
import { Screen3List } from './components/Screen3List';
import { Screen4Report } from './components/Screen4Report';
import { Screen5Guide } from './components/Screen5Guide';
import { Screen6Calculator } from './components/Screen6Calculator';
import { BottomNavigation } from './components/BottomNavigation';

export const MainApp: React.FC = () => {
  const { currentScreen, setCurrentScreen, isRegistered } = useApp();

  // 공유된 면세 리포트 링크(?view=report)로 진입한 경우 즉시 리포트 카드 화면을 렌더링
  const isSharedReportView =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'report';

  const renderScreen = () => {
    if (isSharedReportView) {
      return <Screen4Report />;
    }

    if (!isRegistered || currentScreen === 0) {
      return <Screen0Register />;
    }

    switch (currentScreen) {
      case 1:
        return <Screen1Dashboard />;
      case 2:
        return <Screen2Camera />;
      case 3:
        return <Screen3List />;
      case 4:
        return <Screen4Report />;
      case 5:
        return <Screen5Guide />;
      case 6:
        return <Screen6Calculator />;
      default:
        return <Screen1Dashboard />;
    }
  };

  return (
    <div className="fixed inset-0 h-full max-h-full overflow-hidden bg-slate-100 dark:bg-slate-950 flex justify-center text-gray-900 dark:text-gray-100 transition-colors">
      {/* 480px width mobile wrapper container */}
      <div className="w-full max-w-[480px] h-full max-h-full overflow-hidden bg-slate-50 dark:bg-gray-900 shadow-2xl relative flex flex-col justify-between">
        {/* 상단 고정 틀 및 브랜드 로고 */}
        <header
          className="shrink-0 z-40 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-b border-gray-200/80 dark:border-gray-800 px-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.04)] flex items-center justify-between"
          style={{
            paddingTop: 'max(env(safe-area-inset-top, 0px), 2px)',
            paddingBottom: '5px',
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (isRegistered && !isSharedReportView) {
                setCurrentScreen(1);
              }
            }}
            className="flex items-center gap-2 group focus:outline-none"
          >
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-50 to-indigo-50/90 dark:from-blue-950/60 dark:to-indigo-950/60 border border-blue-200/70 dark:border-blue-800/60 p-1 flex items-center justify-center shadow-xs group-active:scale-95 transition-transform">
              <img
                src="/logo-travel-tax.png"
                alt="여행비서 로고"
                className="w-full h-full object-contain logo-plane-float"
              />
            </div>
            <div className="flex items-baseline gap-1.5 text-left">
              <span className="text-[15px] font-black tracking-tight bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 dark:from-blue-400 dark:via-indigo-300 dark:to-violet-300 bg-clip-text text-transparent">
                여행비서
              </span>
              <span className="text-[9.5px] font-bold tracking-wider uppercase text-gray-400 dark:text-gray-500">
                TAX FREE
              </span>
            </div>
          </button>
        </header>

        <main
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
          style={{
            paddingBottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {renderScreen()}
        </main>
        <BottomNavigation />
      </div>
    </div>
  );
};

export default MainApp;
