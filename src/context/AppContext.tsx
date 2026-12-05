import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { Receipt, ProductItem, ExchangeRates } from '../types';
import { 
  loadFirebaseReceipts, 
  saveFirebaseReceipt, 
  deleteFirebaseReceipt,
  deleteFirebaseFolder,
  getFirebaseUserCredential, 
  updateFirebaseSubscription,
  deleteFirebaseUserAccount,
  isReceiptExpired,
  filterExpiredFolders,
  saveFirebaseFolderCreatedAt,
  RECEIPT_RETENTION_MS
} from '../services/firebaseService';
import { isFirebaseConfigured } from '../firebase';
import { generateFolderName, cleanStoreName, CURRENCY_INFO } from '../types';

interface AppContextType {
  username: string;
  setUsername: (name: string) => void;
  isRegistered: boolean;
  logout: () => void;
  receipts: Receipt[];
  filteredReceipts: Receipt[]; // 현재 선택된 폴더에 해당하는 영수증 목록
  selectedFolder: string; // 현재 선택된 폴더명 (기본: 최신 폴더 또는 첫 폴더)
  setSelectedFolder: (folder: string) => void;
  folders: string[]; // 존재하는 고유한 여행 폴더 목록
  addReceipt: (receipt: Receipt) => void;
  updateReceipt: (receipt: Receipt) => void;
  deleteReceipt: (id: string) => void;
  deleteFolder: (folderName: string) => void;
  addItemToReceipt: (receiptId: string, item: ProductItem) => void;
  updateItemInReceipt: (receiptId: string, item: ProductItem) => void;
  toggleExcludeItem: (receiptId: string, itemId: string) => void;
  deleteItemFromReceipt: (receiptId: string, itemId: string) => void;
  isDarkMode: boolean;
  toggleDarkMode: () => void;
  currentScreen: number;
  setCurrentScreen: (screen: number) => void;
  exitToastVisible: boolean;
  exchangeRates: ExchangeRates;
  convertCurrencyToUSD: (amount: number, currency: string) => number;
  convertUSDToKRW: (usd: number) => number;
  updateExchangeRate: (currency: keyof ExchangeRates, rate: number) => void;
  summaryBgColor: string;
  setSummaryBgColor: (color: string) => void;
  // 구독 및 무료 촬영 카운트
  freeCaptureCount: number;
  isSubscribed: boolean;
  incrementCaptureCount: () => void;
  setSubscription: (subscribed: boolean) => void;
  // 여행 폴더 생성 정보 (날짜, 국가, 도시)
  tripDate: string;
  setTripDate: (date: string) => void;
  tripCountry: string;
  setTripCountry: (country: string) => void;
  tripCity: string;
  setTripCity: (city: string) => void;
}

const DEFAULT_RATES: ExchangeRates = {
  USD: 1,
  KRW: 1380,
  JPY: 153.5,
  EUR: 0.92,
  CNY: 7.23,
};

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // '여원' 계정 재가입을 위한 기존 계정 데이터 1회 초기화
  if (!localStorage.getItem('dutyfree_purged_yeowon_261114')) {
    localStorage.setItem('dutyfree_purged_yeowon_261114', 'true');
    localStorage.removeItem('dutyfree_pw_여원');
    localStorage.removeItem('dutyfree_sec_여원');
    if (localStorage.getItem('dutyfree_username') === '여원') {
      localStorage.removeItem('dutyfree_username');
    }
    try {
      const users: string[] = JSON.parse(localStorage.getItem('dutyfree_all_users') || '[]');
      localStorage.setItem('dutyfree_all_users', JSON.stringify(users.filter((u) => u !== '여원')));
    } catch {
      // ignore
    }
    deleteFirebaseUserAccount('여원').catch(() => {});
  }

  const [username, setUsernameState] = useState<string>(() => {
    return localStorage.getItem('dutyfree_username') || '';
  });
  const [isRegistered, setIsRegistered] = useState<boolean>(() => {
    return !!localStorage.getItem('dutyfree_username');
  });
  const initialScreen = localStorage.getItem('dutyfree_username') ? 1 : 0;
  const [currentScreen, setCurrentScreenState] = useState<number>(initialScreen);
  const [exitToastVisible, setExitToastVisible] = useState<boolean>(false);
  const currentScreenRef = useRef<number>(initialScreen);
  const screenHistoryRef = useRef<number[]>([initialScreen]);
  const lastBackPressRef = useRef<number>(0);
  const exitToastTimerRef = useRef<number | null>(null);

  const setCurrentScreen = useCallback((nextScreen: number) => {
    if (nextScreen === currentScreenRef.current) return;
    const prevScreen = currentScreenRef.current;
    currentScreenRef.current = nextScreen;
    setCurrentScreenState(nextScreen);

    if (typeof window === 'undefined') return;

    // 로그인 직후(0 -> 1) 또는 로그아웃(-> 0) 시 내부 스택 초기화
    if (nextScreen === 0 || (prevScreen === 0 && nextScreen === 1)) {
      screenHistoryRef.current = [nextScreen];
      try {
        window.history.replaceState({ appScreen: true, screen: nextScreen }, '');
      } catch {
        // ignore history errors
      }
      return;
    }

    const nextStack = [...screenHistoryRef.current, nextScreen];
    if (nextStack.length > 30) nextStack.shift();
    screenHistoryRef.current = nextStack;

    try {
      window.history.pushState({ appScreen: true, screen: nextScreen }, '');
    } catch {
      // ignore history errors
    }
  }, []);

  // 휴대폰 하단/제스처 뒤로가기: 앱 내 이전 화면 이동 + 홈 화면 2초 내 2회 입력 시 종료
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isSharedReport = new URLSearchParams(window.location.search).get('view') === 'report';
    if (isSharedReport) return;

    try {
      window.history.replaceState({ appGuard: true, screen: currentScreenRef.current }, '');
      window.history.pushState({ appScreen: true, screen: currentScreenRef.current }, '');
    } catch {
      // ignore history errors
    }

    const handlePopState = (e: PopStateEvent) => {
      if (screenHistoryRef.current.length > 1) {
        screenHistoryRef.current = screenHistoryRef.current.slice(0, -1);
        const prevScreen = screenHistoryRef.current[screenHistoryRef.current.length - 1];
        currentScreenRef.current = prevScreen;
        setCurrentScreenState(prevScreen);
        if (e.state?.appGuard) {
          try {
            window.history.pushState({ appScreen: true, screen: prevScreen }, '');
          } catch {
            // ignore
          }
        }
        return;
      }

      // 서브 화면인데 스택이 비어있는 경우 먼저 홈으로 이동
      if (currentScreenRef.current !== 1 && currentScreenRef.current !== 0) {
        currentScreenRef.current = 1;
        screenHistoryRef.current = [1];
        setCurrentScreenState(1);
        try {
          window.history.pushState({ appScreen: true, screen: 1 }, '');
        } catch {
          // ignore
        }
        return;
      }

      // 홈(또는 로그인) 화면에서 뒤로가기: 2초 내 2번 누르면 종료
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        setExitToastVisible(false);
        if (exitToastTimerRef.current) {
          window.clearTimeout(exitToastTimerRef.current);
          exitToastTimerRef.current = null;
        }
        window.history.back();
      } else {
        lastBackPressRef.current = now;
        setExitToastVisible(true);
        if (exitToastTimerRef.current) {
          window.clearTimeout(exitToastTimerRef.current);
        }
        exitToastTimerRef.current = window.setTimeout(() => {
          setExitToastVisible(false);
          exitToastTimerRef.current = null;
        }, 2000);
        try {
          window.history.pushState({ appScreen: true, screen: currentScreenRef.current }, '');
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (exitToastTimerRef.current) {
        window.clearTimeout(exitToastTimerRef.current);
      }
    };
  }, []);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('dutyfree_darkmode') === 'true';
  });

  const [summaryBgColor, setSummaryBgColorState] = useState<string>(() => {
    return localStorage.getItem('dutyfree_summary_bg') || 'gradient-blue';
  });

  const [freeCaptureCount, setFreeCaptureCountState] = useState<number>(() => {
    const val = localStorage.getItem('dutyfree_free_capture_count');
    return val ? parseInt(val, 10) || 0 : 0;
  });

  const [isSubscribed, setIsSubscribedState] = useState<boolean>(() => {
    return localStorage.getItem('dutyfree_is_subscribed') === 'true';
  });

  const [exchangeRates, setExchangeRates] = useState<ExchangeRates>(() => {
    const saved = localStorage.getItem('dutyfree_rates');
    return saved ? JSON.parse(saved) : DEFAULT_RATES;
  });

  const loadLocalFolderCreatedAt = (): Record<string, number> => {
    try {
      const raw = localStorage.getItem('dutyfree_folder_created_at');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };

  const persistLocalFolderCreatedAt = (map: Record<string, number>) => {
    try {
      localStorage.setItem('dutyfree_folder_created_at', JSON.stringify(map));
    } catch {
      // ignore
    }
  };

  const [receipts, setReceipts] = useState<Receipt[]>(() => {
    const saved = localStorage.getItem('dutyfree_receipts');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const now = Date.now();
        const normalizedList: Receipt[] = (Array.isArray(parsed) ? parsed : []).map((r: any) => ({
          ...r,
          storeName: cleanStoreName(r.storeName),
          folderName: r.folderName || generateFolderName(r.date, r.country || '일본', r.city || '도쿄')
        }));
        // 폴더별 최초 영수증 저장일로부터 30일이 경과한 폴더 및 영수증 자동 필터링(삭제)
        const { activeReceipts, updatedFolderCreatedAt } = filterExpiredFolders(
          normalizedList,
          now,
          loadLocalFolderCreatedAt()
        );
        persistLocalFolderCreatedAt(updatedFolderCreatedAt);
        return activeReceipts;
      } catch (e) {
        console.error(e);
      }
    }
    // 샘플 초기 데이터
    const today = new Date().toISOString().split('T')[0];
    const initialFolder = generateFolderName(today, '일본', '도쿄');
    return [
      {
        id: 'sample-receipt-1',
        date: today,
        storeName: '긴자 백화점',
        country: '일본',
        city: '도쿄',
        folderName: initialFolder,
        inputType: 'manual',
        items: [
          {
            id: 'item-1',
            name: '디올 립스틱 세트',
            category: 'cosmetics_general',
            priceLocal: 15000,
            currency: 'JPY',
            priceUSD: 97.7,
            taxLocal: 1500,
          },
          {
            id: 'item-2',
            name: '프라다 가죽 숄더백',
            category: 'bags',
            priceLocal: 120000,
            currency: 'JPY',
            priceUSD: 781.8,
            taxLocal: 12000,
          },
          {
            id: 'item-3',
            name: '히비키 21년 위스키',
            category: 'liquor',
            priceLocal: 35000,
            currency: 'JPY',
            priceUSD: 228.0,
            taxLocal: 3500,
            liquorBottles: 1,
          }
        ],
        totalUSD: 1107.5,
        createdAt: Date.now() - 3600000 * 24,
      }
    ];
  });

  // Extract all unique folder names
  const folders = useMemo(() => {
    const set = new Set<string>();
    receipts.forEach(r => {
      if (r.folderName) set.add(r.folderName);
    });
    const list = Array.from(set);
    if (list.length === 0) {
      list.push(generateFolderName(new Date().toISOString().split('T')[0], '일본', '도쿄'));
    }
    return list;
  }, [receipts]);

  const [tripDate, setTripDateState] = useState<string>('');
  const [tripCountry, setTripCountryState] = useState<string>('');
  const [tripCity, setTripCityState] = useState<string>('');

  const setTripDate = (date: string) => {
    setTripDateState(date);
  };
  const setTripCountry = (country: string) => {
    setTripCountryState(country);
  };
  const setTripCity = (city: string) => {
    setTripCityState(city);
  };

  const [selectedFolder, setSelectedFolderState] = useState<string>(() => {
    const saved = localStorage.getItem('dutyfree_selected_folder');
    return saved || '';
  });

  // Keep selectedFolder valid
  useEffect(() => {
    if (!selectedFolder || !folders.includes(selectedFolder)) {
      if (folders.length > 0) {
        setSelectedFolderState(folders[0]);
      }
    }
  }, [folders, selectedFolder]);

  const setSelectedFolder = (folder: string) => {
    setSelectedFolderState(folder);
    localStorage.setItem('dutyfree_selected_folder', folder);
  };

  const setSummaryBgColor = (color: string) => {
    setSummaryBgColorState(color);
    localStorage.setItem('dutyfree_summary_bg', color);
  };

  // Filtered receipts by currently selected folder
  const filteredReceipts = useMemo(() => {
    if (!selectedFolder) return receipts;
    return receipts.filter(r => r.folderName === selectedFolder);
  }, [receipts, selectedFolder]);

  // 안전한 로컬스토리지 저장 헬퍼 (QuotaExceededError로 인한 빈화면 크래시 원천 차단)
  const persistReceiptsSafely = (list: Receipt[]) => {
    try {
      localStorage.setItem('dutyfree_receipts', JSON.stringify(list));
    } catch (err) {
      console.warn('localStorage quota exceeded, saving lightweight receipts:', err);
      try {
        const lightweight = list.map(r => ({
          ...r,
          imageUrl: r.imageUrl && r.imageUrl.length > 50000 ? undefined : r.imageUrl
        }));
        localStorage.setItem('dutyfree_receipts', JSON.stringify(lightweight));
      } catch (e2) {
        console.error('Failed to save receipts to localStorage:', e2);
      }
    }
  };

  // Save receipts
  useEffect(() => {
    persistReceiptsSafely(receipts);
  }, [receipts]);

  // Firebase 연결 시 유저 변경 시 Firestore에서 영수증 및 구독/카운트 로드
  useEffect(() => {
    if (username && isFirebaseConfigured) {
      // 1. 영수증 로드 (로컬에 방금 저장된 영수증이 누락되지 않도록 병합 및 폴더 최초 저장일 기준 30일 경과 폴더 자동 삭제)
      loadFirebaseReceipts(username).then((remoteReceipts: Receipt[]) => {
        const now = Date.now();
        if (remoteReceipts && remoteReceipts.length > 0) {
          setReceipts(prev => {
            const remoteIds = new Set(remoteReceipts.map(r => r.id));
            const unsyncedLocal = prev.filter(
              r => !remoteIds.has(r.id) && r.id !== 'sample-receipt-1' && !isReceiptExpired(r, now)
            );
            const combined = [...unsyncedLocal, ...remoteReceipts];
            const { activeReceipts, expiredReceipts, expiredFolderNames, updatedFolderCreatedAt } =
              filterExpiredFolders(combined, now, loadLocalFolderCreatedAt());

            persistLocalFolderCreatedAt(updatedFolderCreatedAt);
            const activeIds = new Set(activeReceipts.map(r => r.id));
            unsyncedLocal
              .filter(r => activeIds.has(r.id))
              .forEach(r => saveFirebaseReceipt(username, r));

            if (expiredReceipts.length > 0 || expiredFolderNames.length > 0) {
              expiredFolderNames.forEach((fn) => {
                const ids = expiredReceipts.filter(r => r.folderName === fn).map(r => r.id);
                deleteFirebaseFolder(username, fn, ids);
              });
            }

            const sorted = activeReceipts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            persistReceiptsSafely(sorted);
            return sorted;
          });
        } else if (receipts.length > 0) {
          // 로컬 영수증이 있으면 만료되지 않은 폴더의 항목만 Firebase 업로드 동기화
          const { activeReceipts, expiredReceipts, expiredFolderNames, updatedFolderCreatedAt } =
            filterExpiredFolders(receipts, now, loadLocalFolderCreatedAt());
          persistLocalFolderCreatedAt(updatedFolderCreatedAt);
          if (expiredReceipts.length > 0 || expiredFolderNames.length > 0) {
            setReceipts(activeReceipts);
            persistReceiptsSafely(activeReceipts);
            expiredFolderNames.forEach((fn) => {
              const ids = expiredReceipts.filter(r => r.folderName === fn).map(r => r.id);
              deleteFirebaseFolder(username, fn, ids);
            });
          }
          activeReceipts.forEach(r => saveFirebaseReceipt(username, r));
        }
      });

      // 2. 계정 정보 (무료 촬영 횟수, 구독 상태) 동기화
      getFirebaseUserCredential(username).then((userCred) => {
        if (userCred) {
          if (typeof userCred.freeCaptureCount === 'number') {
            setFreeCaptureCountState(userCred.freeCaptureCount);
            localStorage.setItem('dutyfree_free_capture_count', String(userCred.freeCaptureCount));
          }
          if (typeof userCred.isSubscribed === 'boolean') {
            setIsSubscribedState(userCred.isSubscribed);
            localStorage.setItem('dutyfree_is_subscribed', userCred.isSubscribed ? 'true' : 'false');
          }
        }
      });
    }
  }, [username]);


  // Save exchange rates
  useEffect(() => {
    localStorage.setItem('dutyfree_rates', JSON.stringify(exchangeRates));
  }, [exchangeRates]);

  // 앱 진입 시 실시간 API 환율 동기화 (홈화면 현황 박스와 면세리포트 환율 일치)
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted || !data || !data.rates) return;
        setExchangeRates((prev) => {
          const next = { ...prev };
          if (typeof data.rates.KRW === 'number' && data.rates.KRW > 0) {
            next.KRW = Math.round(data.rates.KRW * 100) / 100;
          }
          if (typeof data.rates.JPY === 'number' && data.rates.JPY > 0) {
            next.JPY = Math.round(data.rates.JPY * 100) / 100;
          }
          if (typeof data.rates.EUR === 'number' && data.rates.EUR > 0) {
            next.EUR = Math.round(data.rates.EUR * 10000) / 10000;
          }
          if (typeof data.rates.CNY === 'number' && data.rates.CNY > 0) {
            next.CNY = Math.round(data.rates.CNY * 100) / 100;
          }
          return next;
        });
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));

    return () => {
      isMounted = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  // Dark mode toggle in html class
  useEffect(() => {
    localStorage.setItem('dutyfree_darkmode', isDarkMode ? 'true' : 'false');
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const setUsername = (name: string) => {
    const cleanName = name.trim();
    if (cleanName) {
      localStorage.setItem('dutyfree_username', cleanName);
      setUsernameState(cleanName);
      setIsRegistered(true);
      setCurrentScreen(1);
    }
  };

  const logout = () => {
    localStorage.removeItem('dutyfree_username');
    setUsernameState('');
    setIsRegistered(false);
    setCurrentScreen(0);
  };

  const toggleDarkMode = () => {
    setIsDarkMode(prev => !prev);
  };

  const convertCurrencyToUSD = (amount: number, currency: string): number => {
    const upper = String(currency || 'USD').trim().toUpperCase();
    if (!Number.isFinite(amount)) return 0;
    if (upper === 'USD') return amount;
    const liveRate = exchangeRates[upper];
    const fallbackRate = CURRENCY_INFO[upper]?.rateToUSD;
    const rate =
      Number.isFinite(liveRate) && liveRate > 0
        ? liveRate
        : Number.isFinite(fallbackRate) && fallbackRate > 0
        ? fallbackRate
        : 1;
    return parseFloat((amount / rate).toFixed(2));
  };

  const convertUSDToKRW = (usd: number): number => {
    return Math.round(usd * (exchangeRates.KRW || 1380));
  };

  const updateExchangeRate = (currency: keyof ExchangeRates, rate: number) => {
    setExchangeRates(prev => ({
      ...prev,
      [currency]: rate
    }));
  };

  const incrementCaptureCount = () => {
    setFreeCaptureCountState(prev => {
      const next = prev + 1;
      localStorage.setItem('dutyfree_free_capture_count', String(next));
      if (username && isFirebaseConfigured) {
        updateFirebaseSubscription(username, next, isSubscribed);
      }
      return next;
    });
  };

  const setSubscription = (sub: boolean) => {
    setIsSubscribedState(sub);
    localStorage.setItem('dutyfree_is_subscribed', sub ? 'true' : 'false');
    if (username && isFirebaseConfigured) {
      updateFirebaseSubscription(username, freeCaptureCount, sub);
    }
  };

  // 30일 경과 폴더 주기적 자동 삭제 체크 (앱 실행 중에도 최초 저장일 기준 30일 경과 시 로컬 및 Firebase에서 삭제)
  useEffect(() => {
    const purgeExpiredFolders = () => {
      const now = Date.now();
      setReceipts((prev) => {
        const { activeReceipts, expiredReceipts, expiredFolderNames, updatedFolderCreatedAt } =
          filterExpiredFolders(prev, now, loadLocalFolderCreatedAt());
        if (expiredReceipts.length === 0 && expiredFolderNames.length === 0) {
          return prev;
        }
        persistLocalFolderCreatedAt(updatedFolderCreatedAt);
        persistReceiptsSafely(activeReceipts);
        if (username && isFirebaseConfigured) {
          expiredFolderNames.forEach((fn) => {
            const ids = expiredReceipts.filter((r) => r.folderName === fn).map((r) => r.id);
            deleteFirebaseFolder(username, fn, ids);
          });
        }
        return activeReceipts;
      });
    };

    const intervalId = window.setInterval(purgeExpiredFolders, 60 * 60 * 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        purgeExpiredFolders();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [username]);

  const addReceipt = (receipt: Receipt) => {
    const createdAt = (typeof receipt.createdAt === 'number' && receipt.createdAt > 0) ? receipt.createdAt : Date.now();
    const receiptWithExpiry: Receipt = {
      ...receipt,
      createdAt,
      expiresAt: createdAt + RECEIPT_RETENTION_MS,
    };
    if (receiptWithExpiry.folderName) {
      const folderMap = loadLocalFolderCreatedAt();
      if (!folderMap[receiptWithExpiry.folderName] || createdAt < folderMap[receiptWithExpiry.folderName]) {
        folderMap[receiptWithExpiry.folderName] = createdAt;
        persistLocalFolderCreatedAt(folderMap);
        if (username && isFirebaseConfigured) {
          saveFirebaseFolderCreatedAt(username, folderMap);
        }
      }
    }
    setReceipts(prev => {
      const updated = [receiptWithExpiry, ...prev];
      persistReceiptsSafely(updated);
      return updated;
    });
    // Automatically select the new receipt's folder
    if (receiptWithExpiry.folderName) {
      setSelectedFolder(receiptWithExpiry.folderName);
    }
    if (username && isFirebaseConfigured) {
      saveFirebaseReceipt(username, receiptWithExpiry);
    }
  };

  const updateReceipt = (updated: Receipt) => {
    setReceipts(prev => {
      const next = prev.map(r => r.id === updated.id ? updated : r);
      persistReceiptsSafely(next);
      return next;
    });
    if (username && isFirebaseConfigured) {
      saveFirebaseReceipt(username, updated);
    }
  };

  const deleteReceipt = (id: string) => {
    setReceipts(prev => {
      const next = prev.filter(r => r.id !== id);
      persistReceiptsSafely(next);
      return next;
    });
    if (username && isFirebaseConfigured) {
      deleteFirebaseReceipt(username, id);
    }
  };

  const deleteFolder = (folderName: string) => {
    if (!folderName) return;
    const matchingIds = receipts
      .filter((r) => r.folderName === folderName)
      .map((r) => r.id);

    setReceipts((prev) => {
      const next = prev.filter((r) => r.folderName !== folderName);
      persistReceiptsSafely(next);
      return next;
    });

    const folderMap = loadLocalFolderCreatedAt();
    if (folderName in folderMap) {
      delete folderMap[folderName];
      persistLocalFolderCreatedAt(folderMap);
    }

    if (selectedFolder === folderName) {
      const remaining = folders.filter((f) => f !== folderName);
      const nextFolder = remaining[0] || '';
      setSelectedFolderState(nextFolder);
      if (nextFolder) {
        localStorage.setItem('dutyfree_selected_folder', nextFolder);
      } else {
        localStorage.removeItem('dutyfree_selected_folder');
      }
    }

    if (username && isFirebaseConfigured) {
      deleteFirebaseFolder(username, folderName, matchingIds);
    }
  };

  const addItemToReceipt = (receiptId: string, item: ProductItem) => {
    setReceipts(prev => prev.map(r => {
      if (r.id === receiptId) {
        const updatedItems = [...r.items, item];
        const newTotal = updatedItems.reduce((acc, cur) => acc + cur.priceUSD, 0);
        return {
          ...r,
          items: updatedItems,
          totalUSD: parseFloat(newTotal.toFixed(2))
        };
      }
      return r;
    }));
  };

  const updateItemInReceipt = (receiptId: string, updatedItem: ProductItem) => {
    setReceipts(prev => prev.map(r => {
      if (r.id === receiptId) {
        const updatedItems = r.items.map(it => it.id === updatedItem.id ? updatedItem : it);
        const newTotal = updatedItems.reduce((acc, cur) => acc + cur.priceUSD, 0);
        return {
          ...r,
          items: updatedItems,
          totalUSD: parseFloat(newTotal.toFixed(2))
        };
      }
      return r;
    }));
  };

  const toggleExcludeItem = (receiptId: string, itemId: string) => {
    setReceipts(prev => prev.map(r => {
      if (r.id === receiptId) {
        const updatedItems = r.items.map(it => {
          if (it.id === itemId) {
            return { ...it, excludedFromDuty: !it.excludedFromDuty };
          }
          return it;
        });
        return {
          ...r,
          items: updatedItems,
        };
      }
      return r;
    }));
  };

  const deleteItemFromReceipt = (receiptId: string, itemId: string) => {
    setReceipts(prev => prev.map(r => {
      if (r.id === receiptId) {
        const updatedItems = r.items.filter((i: ProductItem) => i.id !== itemId);
        const newTotal = updatedItems.reduce((acc: number, cur: ProductItem) => acc + cur.priceUSD, 0);
        return {
          ...r,
          items: updatedItems,
          totalUSD: parseFloat(newTotal.toFixed(2))
        };
      }
      return r;
    }));
  };

  return (
    <AppContext.Provider
      value={{
        username,
        setUsername,
        isRegistered,
        logout,
        receipts,
        filteredReceipts,
        selectedFolder,
        setSelectedFolder,
        folders,
        addReceipt,
        updateReceipt,
        deleteReceipt,
        deleteFolder,
        addItemToReceipt,
        updateItemInReceipt,
        toggleExcludeItem,
        deleteItemFromReceipt,
        isDarkMode,
        toggleDarkMode,
        currentScreen,
        setCurrentScreen,
        exitToastVisible,
        exchangeRates,
        convertCurrencyToUSD,
        convertUSDToKRW,
        updateExchangeRate,
        summaryBgColor,
        setSummaryBgColor,
        freeCaptureCount,
        isSubscribed,
        incrementCaptureCount,
        setSubscription,
        tripDate,
        setTripDate,
        tripCountry,
        setTripCountry,
        tripCity,
        setTripCity,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
