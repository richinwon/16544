import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import type { Receipt, ProductItem, ProductCategory } from '../types';
import { CATEGORY_LABELS, CATEGORY_TAX_RATES, CATEGORY_ORDER, CURRENCY_INFO, generateFolderName, parseFolderName, cleanStoreName, isNonShoppingCategory, getItemCategoryDisplayLabel } from '../types';
import { calculateDuty } from '../utils/dutyCalculator';
import { recognizeReceipt, compressReceiptThumbnail } from '../utils/ocrService';
import * as XLSX from 'xlsx';
import { FolderSelect } from './FolderSelect';
import { ManualReceiptModal } from './ManualReceiptModal';
import { useScrollLock } from '../utils/useScrollLock';
import { 
  Plus, 
  Trash2, 
  Receipt as ReceiptIcon, 
  Calendar, 
  X, 
  Folder, 
  FolderOpen, 
  ChevronDown, 
  ChevronUp, 
  Coins, 
  Download, 
  Edit2, 
  Check, 
  AlertCircle,
  Minus,
  CheckCircle2,
  Camera,
  FileText,
  PieChart,
  ShoppingBag,
  ArrowUpDown,
  Utensils,
  TrainFront,
  BedDouble,
  Ticket,
  MoreHorizontal,
  Image as ImageIcon,
  CheckSquare,
  Square,
  Upload
} from 'lucide-react';

// 국가별 사후환급 신청 가능한 최소 한도 금액 및 합산/실수령 계산 기준 (14개국 공식 기준)
type RefundCountryCode =
  | 'JP' | 'TH' | 'VN' | 'TW' | 'CN' | 'SG' | 'ID'
  | 'FR' | 'IT' | 'DE' | 'AT' | 'CH' | 'AE' | 'AU';

interface CountryRefundRule {
  code: RefundCountryCode;
  match: string[];
  minAmount: number;
  currency: string;
  aggregation: 'same_day' | 'same_day_store' | 'single';
}

const REFUND_MINIMUMS: CountryRefundRule[] = [
  { code: 'JP', match: ['일본', '도쿄', '오사카', '후쿠오카', '교토', '삿포로', '오키나와', '나고야'], minAmount: 5000, currency: 'JPY', aggregation: 'same_day_store' },
  { code: 'TH', match: ['태국', '방콕', '푸켓', '치앙마이', '파타야'], minAmount: 2000, currency: 'THB', aggregation: 'same_day' },
  { code: 'VN', match: ['베트남', '다낭', '하노이', '호치민', '나트랑', '푸꾸옥'], minAmount: 2000000, currency: 'VND', aggregation: 'same_day' },
  { code: 'TW', match: ['대만', '타이베이', '가오슝', '타이중'], minAmount: 2000, currency: 'TWD', aggregation: 'same_day' },
  { code: 'CN', match: ['중국', '상하이', '베이징', '광저우', '칭다오', '심천'], minAmount: 200, currency: 'CNY', aggregation: 'same_day' },
  { code: 'SG', match: ['싱가포르'], minAmount: 100, currency: 'SGD', aggregation: 'same_day_store' },
  { code: 'ID', match: ['인도네시아', '발리', '자카르타'], minAmount: 500000, currency: 'IDR', aggregation: 'single' },
  { code: 'FR', match: ['프랑스', '파리', '니스', '리옹'], minAmount: 100.01, currency: 'EUR', aggregation: 'same_day' },
  { code: 'IT', match: ['이탈리아', '로마', '밀라노', '피렌체', '베네치아'], minAmount: 70.01, currency: 'EUR', aggregation: 'same_day' },
  { code: 'DE', match: ['독일', '베를린', '뮌헨', '프랑크푸르트'], minAmount: 50.01, currency: 'EUR', aggregation: 'same_day' },
  { code: 'AT', match: ['오스트리아', '비엔나', '빈', '잘츠부르크'], minAmount: 75.01, currency: 'EUR', aggregation: 'same_day' },
  { code: 'CH', match: ['스위스', '취리히', '제네바', '인터라켄', '루체른'], minAmount: 300, currency: 'CHF', aggregation: 'same_day' },
  { code: 'AE', match: ['아랍에미리트', '두바이', '아부다비', 'UAE'], minAmount: 250, currency: 'AED', aggregation: 'single' },
  { code: 'AU', match: ['호주', '오스트레일리아', '시드니', '멜버른', '브리즈번'], minAmount: 300, currency: 'AUD', aggregation: 'single' },
];

// 일본 식음료 품목 판별 헬퍼 (대행수수료 차감 실수령 기준: 식음료 5.8%, 일반/미구분 7.0%)
const isJapanFoodBeverageItem = (item: ProductItem): boolean => {
  const name = (item.name || '').toLowerCase();
  return /식품|음료|과자|초콜릿|스낵|사탕|젤리|빵|녹차|말차|커피|라면|간식|디저트|쿠키|케이크|도쿄바나나|로이스|키캣|포키|snack|chocolate|candy|cookie|tea|coffee|drink|beverage|food|ramen|matcha|sweets/i.test(
    name
  );
};

// 중국 13%/9%/기본 과세 품목별 실수령률 판별 헬퍼 (대행수수료 2% 차감 후: 13% -> 0.09, 9% -> 0.07, 미구분/기본 -> 0.08)
const getChinaRefundRate = (item: ProductItem): number => {
  const name = (item.name || '').toLowerCase();
  if (/도서|서적|책|잡지|신문|농산물|곡물|식용유|book|magazine/i.test(name)) {
    return 0.07;
  }
  if (
    item.category === 'clothing_shoes' ||
    item.category === 'jewelry' ||
    item.category === 'luxury_watch_bag' ||
    item.category === 'fur' ||
    item.category === 'bags' ||
    item.category === 'liquor' ||
    item.category === 'tobacco' ||
    item.category === 'perfume'
  ) {
    return 0.09;
  }
  return 0.08;
};

// 국가별 대행/취급 수수료 차감 후 실수령액 기준 예상환급액 계산 함수 (현지 통화 기준, 0 이상 보정)
const computeCountryNetRefund = (
  countryCode: RefundCountryCode,
  totalAmount: number,
  items: ProductItem[]
): number => {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) return 0;

  let rawRefund = 0;
  switch (countryCode) {
    case 'JP':
      rawRefund = items.reduce((sum, it) => {
        const p = Number(it.priceLocal) || 0;
        if (p <= 0) return sum;
        const rate = isJapanFoodBeverageItem(it) ? 0.058 : 0.07;
        return sum + p * rate;
      }, 0);
      break;
    case 'TH':
      rawRefund = totalAmount * 0.05;
      break;
    case 'VN':
      rawRefund = totalAmount * (8 / 108) * 0.85;
      break;
    case 'TW':
      rawRefund = Math.floor(Math.round((totalAmount / 1.05) * 0.05) * 0.8);
      break;
    case 'CN':
      rawRefund = items.reduce((sum, it) => {
        const p = Number(it.priceLocal) || 0;
        if (p <= 0) return sum;
        return sum + p * getChinaRefundRate(it);
      }, 0);
      break;
    case 'SG':
      rawRefund = totalAmount * 0.065;
      break;
    case 'ID':
      rawRefund = totalAmount * 0.08;
      break;
    case 'FR':
      rawRefund = totalAmount * 0.12;
      break;
    case 'IT':
      rawRefund = totalAmount * 0.125;
      break;
    case 'DE':
      rawRefund = totalAmount * 0.11;
      break;
    case 'AT':
      rawRefund = totalAmount * 0.12;
      break;
    case 'CH':
      rawRefund = totalAmount * 0.045;
      break;
    case 'AE':
      rawRefund = Math.max(0, totalAmount * (5 / 105) * 0.85 - 4.8);
      break;
    case 'AU':
      rawRefund = totalAmount / 11;
      break;
    default:
      rawRefund = 0;
  }

  return Number.isFinite(rawRefund) ? Math.max(0, rawRefund) : 0;
};

// 숫자 입력란 천 단위 콤마 포맷팅 및 파싱 유틸리티
const formatNumericInputWithCommas = (val: string): string => {
  const cleaned = String(val || '').replace(/[^0-9.]/g, '');
  if (!cleaned) return '';
  const parts = cleaned.split('.');
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (parts.length > 1) {
    return `${intPart}.${parts.slice(1).join('').slice(0, 2)}`;
  }
  return intPart;
};

const parseNumericFromFormatted = (val: string): number => {
  return parseFloat(String(val || '').replace(/,/g, '')) || 0;
};

export const Screen3List: React.FC = () => {
  const { 
    receipts, 
    filteredReceipts,
    selectedFolder,
    setSelectedFolder,
    folders,
    addReceipt,
    deleteReceipt, 
    addItemToReceipt, 
    updateItemInReceipt,
    toggleExcludeItem,
    deleteItemFromReceipt, 
    convertCurrencyToUSD,
    convertUSDToKRW,
    exchangeRates,
    tripDate,
    tripCountry,
    tripCity
  } = useApp();

  const [activeTab, setActiveTab] = useState<'individual' | 'byConsumption' | 'byDate'>('individual');
  
  // Modal for receipt image
  const [selectedReceipt, setSelectedReceipt] = useState<Receipt | null>(null);

  // [개별영수증] 탭(1번째 탭): 폴더별 날짜 정렬(기본 오름차순), 펼쳐진 날짜
  const [individualFolderDateSort, setIndividualFolderDateSort] = useState<Record<string, 'asc' | 'desc'>>({});
  const [expandedIndividualDates, setExpandedIndividualDates] = useState<Record<string, boolean>>({});

  // [소비유형별] 탭(2번째 탭): 펼쳐진 소비유형 ID, 날짜 정렬(기본 오름차순), 펼쳐진 날짜
  const [expandedConsumptionTypes, setExpandedConsumptionTypes] = useState<Record<string, boolean>>({});
  const [consumptionDateSort, setConsumptionDateSort] = useState<Record<string, 'asc' | 'desc'>>({});
  const [expandedConsumptionDates, setExpandedConsumptionDates] = useState<Record<string, boolean>>({});

  // [면세품목별] 탭(3번째 탭): 펼쳐진 품목분류 ID, 분류별 날짜 정렬(기본 오름차순), 펼쳐진 날짜
  const [expandedDutyCategories, setExpandedDutyCategories] = useState<Record<string, boolean>>({});
  const [dutyCategoryDateSort, setDutyCategoryDateSort] = useState<Record<string, 'asc' | 'desc'>>({});
  const [expandedDutyCategoryDates, setExpandedDutyCategoryDates] = useState<Record<string, boolean>>({});

  // 3개 탭 공통 3단계: 상점명/결제액 클릭 시 열리는 품목 상세 팝업 (개별영수증의 경우 영수증 원본/품목추가/수정/삭제 지원)
  const [selectedReceiptItemsPopup, setSelectedReceiptItemsPopup] = useState<{
    theme: 'emerald' | 'purple' | 'blue';
    receiptId: string;
    date: string;
    storeName: string;
    subTitle?: string;
    items: ProductItem[];
    allowReceiptEdit?: boolean;
  } | null>(null);

  // Folder collapse toggle map for Tab 1
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  // Direct manual receipt add modal
  const [showDirectManualModal, setShowDirectManualModal] = useState(false);
  // 영수증 추가 버튼 클릭 시 촬영 / 수기 등록 선택 옵션 모달
  const [showAddReceiptChoiceModal, setShowAddReceiptChoiceModal] = useState(false);
  const directCameraInputRef = useRef<HTMLInputElement>(null);
  const directMultiFileInputRef = useRef<HTMLInputElement>(null);
  const [isDirectAnalyzing, setIsDirectAnalyzing] = useState(false);
  const [directAnalyzeStatus, setDirectAnalyzeStatus] = useState('AI가 영수증을 분석 중입니다...');
  const [directAnalysisModal, setDirectAnalysisModal] = useState<{
    type: 'success' | 'error';
    message: string;
    onConfirm?: () => void;
  } | null>(null);
  const [receiptIdToDelete, setReceiptIdToDelete] = useState<string | null>(null);

  const processDirectReceiptFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const totalFiles = files.length;
    let successCount = 0;
    let failCount = 0;
    let hasNotReceiptError = false;
    let lastFolderName = selectedFolder;

    try {
      setIsDirectAnalyzing(true);

      for (let idx = 0; idx < totalFiles; idx++) {
        const file = files[idx];
        setDirectAnalyzeStatus(
          totalFiles > 1
            ? `AI가 영수증을 분석 중입니다... (${idx + 1}/${totalFiles})`
            : 'AI가 영수증을 분석 중입니다...'
        );

        try {
          const imgSrc = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (ev) => resolve(ev.target?.result as string);
            reader.onerror = () => reject(new Error('FILE_READ_ERROR'));
            reader.readAsDataURL(file);
          });

          const parsedFolderHint = parseFolderName(selectedFolder);
          const countryHint = `${tripCountry || parsedFolderHint.country || ''} ${tripCity || parsedFolderHint.city || ''}`.trim();
          const parsed = await recognizeReceipt(imgSrc, undefined, countryHint);
          if (
            !parsed ||
            parsed.classification !== 'RECEIPT' ||
            !parsed.storeName ||
            !parsed.totalLocal ||
            parsed.totalLocal <= 0 ||
            !Array.isArray(parsed.items) ||
            parsed.items.length === 0
          ) {
            throw new Error('NOT_RECEIPT_IMAGE');
          }

          const totalUSD = parsed.items.reduce((sum, item) => sum + (Number(item.priceUSD) || 0), 0);
          if (!Number.isFinite(totalUSD) || totalUSD <= 0) {
            throw new Error('NOT_RECEIPT_IMAGE');
          }

          const compactThumbnail = await compressReceiptThumbnail(imgSrc);
          const parsedFolder = parseFolderName(selectedFolder);
          const targetCountry = tripCountry || parsedFolder.country || '일본';
          const targetCity = tripCity || parsedFolder.city || '도쿄';
          const targetDate = tripDate || parsed.date || new Date().toISOString().split('T')[0];
          const targetFolderName = selectedFolder || generateFolderName(targetDate, targetCountry, targetCity);
          lastFolderName = targetFolderName;

          const newReceipt: Receipt = {
            id: 'receipt-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).substring(2, 7),
            date: targetDate,
            country: targetCountry,
            city: targetCity,
            folderName: targetFolderName,
            storeName: cleanStoreName(parsed.storeName),
            imageUrl: compactThumbnail,
            inputType: 'ai',
            items: parsed.items,
            totalUSD: Math.round(totalUSD * 100) / 100,
            totalTax: parsed.totalTax > 0 ? parsed.totalTax : undefined,
            createdAt: Date.now() + idx,
          };

          addReceipt(newReceipt);
          successCount += 1;
        } catch (err: any) {
          failCount += 1;
          const errMsg = String(err?.message || '');
          if (errMsg === 'NOT_RECEIPT_IMAGE' || errMsg === 'RECEIPT_RECOGNITION_FAILED') {
            hasNotReceiptError = true;
          }
        }
      }

      if (successCount > 0 && failCount === 0) {
        setDirectAnalysisModal({
          type: 'success',
          message:
            totalFiles > 1
              ? `✨ 영수증 ${successCount}건 분석 완료!\n여행 폴더 [${lastFolderName}]에 안전하게 저장되었습니다.`
              : `✨ 영수증 분석 완료!\n여행 폴더 [${lastFolderName}]에 안전하게 저장되었습니다.`,
        });
      } else if (successCount > 0 && failCount > 0) {
        setDirectAnalysisModal({
          type: 'success',
          message: `✨ 영수증 ${successCount}건 분석 및 저장 완료!\n(${failCount}건은 영수증으로 인식되지 않아 제외되었습니다.)`,
        });
      } else if (hasNotReceiptError) {
        setDirectAnalysisModal({
          type: 'error',
          message: '영수증이 아닌 이미지로 판단되었습니다. 실제 영수증을 선택해 주세요.',
          onConfirm: () => setShowDirectManualModal(true),
        });
      } else {
        setDirectAnalysisModal({
          type: 'error',
          message: 'AI 분석 중 오류가 발생했습니다. 다시 시도해 주세요.',
        });
      }
    } finally {
      setIsDirectAnalyzing(false);
      setDirectAnalyzeStatus('AI가 영수증을 분석 중입니다...');
    }
  };

  const handleDirectCameraCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    await processDirectReceiptFiles(files);
  };

  const handleDirectMultiFileCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    await processDirectReceiptFiles(files);
  };

  // Direct item add modal
  const [targetReceiptForAdd, setTargetReceiptForAdd] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<ProductCategory>('cosmetics_general');
  const [newItemCustomCategoryText, setNewItemCustomCategoryText] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemCurrency, setNewItemCurrency] = useState<string>('USD');
  const [newItemQuantity, setNewItemQuantity] = useState<number>(1);
  const [newItemPerfumeMl, setNewItemPerfumeMl] = useState<number>(50);
  const [newItemTax, setNewItemTax] = useState('');
  const [isAddCatDropdownOpen, setIsAddCatDropdownOpen] = useState(false);
  const [isAddCurrDropdownOpen, setIsAddCurrDropdownOpen] = useState(false);

  // Modal for editing an existing item
  const [editingItemData, setEditingItemData] = useState<{
    receiptId: string;
    item: ProductItem;
  } | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<ProductCategory>('cosmetics_general');
  const [editCustomCategoryText, setEditCustomCategoryText] = useState('');
  const [editPriceLocal, setEditPriceLocal] = useState('');
  const [editTaxLocal, setEditTaxLocal] = useState('');
  const [editCurrency, setEditCurrency] = useState<string>('USD');
  const [editQuantity, setEditQuantity] = useState<number>(1);
  const [editPerfumeMl, setEditPerfumeMl] = useState<number>(50);
  const [isEditCatDropdownOpen, setIsEditCatDropdownOpen] = useState(false);
  const [isEditCurrDropdownOpen, setIsEditCurrDropdownOpen] = useState(false);

  useScrollLock(
    !!selectedReceipt ||
    !!selectedReceiptItemsPopup ||
    !!targetReceiptForAdd ||
    !!editingItemData ||
    !!directAnalysisModal ||
    showAddReceiptChoiceModal ||
    showDirectManualModal ||
    isAddCatDropdownOpen ||
    isAddCurrDropdownOpen ||
    isEditCatDropdownOpen ||
    isEditCurrDropdownOpen
  );

  // 상단 슬라이드다운 Toast 알림 상태 (영수증 수기등록 창과 동일)
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'error' | 'success'>('error');

  const showToast = (msg: string, type: 'error' | 'success' = 'error') => {
    setToastMessage(msg);
    setToastType(type);
  };

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => {
      setToastMessage(null);
    }, 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const toggleFolderCollapse = (folderName: string) => {
    setCollapsedFolders(prev => ({
      ...prev,
      [folderName]: !prev[folderName]
    }));
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) {
      showToast('품목명을 입력해 주세요!');
      return;
    }
    if (!newItemQuantity || newItemQuantity < 1) {
      showToast('수량을 1 이상 입력해 주세요!');
      return;
    }
    if (newItemCategory === 'perfume' || newItemCategory === 'liquor') {
      if (!newItemPerfumeMl || newItemPerfumeMl <= 0) {
        showToast('용량(ml)을 올바르게 입력해 주세요!');
        return;
      }
    }
    const price = parseNumericFromFormatted(newItemPrice);
    if (!newItemPrice || price <= 0) {
      showToast('결제 금액을 올바르게 입력해 주세요!');
      return;
    }
    if (!targetReceiptForAdd) return;

    const isTaxExcludedCategory = isNonShoppingCategory(newItemCategory);
    const priceUSD = convertCurrencyToUSD(price, newItemCurrency);
    const isPerfume = newItemCategory === 'perfume';
    const isLiquor = newItemCategory === 'liquor';
    const isTobacco = newItemCategory === 'tobacco';
    const q = Math.max(1, Math.floor(newItemQuantity || 1));
    const perfumeVal = isPerfume ? (newItemPerfumeMl || 50) : undefined;
    const liquorMlVal = isLiquor ? (newItemPerfumeMl || 750) : undefined;

    const item: ProductItem = {
      id: 'item-' + Date.now(),
      name: newItemName.trim(),
      category: newItemCategory,
      customCategoryText: newItemCategory === 'etc' && newItemCustomCategoryText.trim() ? newItemCustomCategoryText.trim().slice(0, 5) : undefined,
      priceLocal: price,
      currency: newItemCurrency,
      priceUSD: priceUSD,
      quantity: q,
      taxLocal: isTaxExcludedCategory ? 0 : parseNumericFromFormatted(newItemTax),
      liquorBottles: isLiquor ? q : undefined,
      liquorMl: liquorMlVal,
      tobaccoPacks: isTobacco ? (q * 10) : undefined,
      perfumeMl: perfumeVal,
    };

    addItemToReceipt(targetReceiptForAdd, item);

    if (selectedReceipt && selectedReceipt.id === targetReceiptForAdd) {
      setSelectedReceipt({
        ...selectedReceipt,
        items: [...selectedReceipt.items, item],
        totalUSD: parseFloat((selectedReceipt.totalUSD + priceUSD).toFixed(2))
      });
    }

    setTargetReceiptForAdd(null);
    setNewItemName('');
    setNewItemCustomCategoryText('');
    setNewItemPrice('');
    setNewItemTax('');
    setNewItemQuantity(1);
    setNewItemPerfumeMl(50);
  };

  // Export folder purchases to authentic Excel (.xlsx) file
  const handleExportExcel = (folderName: string, rList: Receipt[]) => {
    const headers = [
      '여행명',
      '날짜',
      '구매처(상점명)',
      '품목명',
      '수량',
      '통화',
      '결제액(현지화)',
      '환산액(USD)',
      '세금(현지화)',
      '품목분류',
      '품목별 간이과세율(%)',
      '면세한도 합산여부'
    ];

    const dataRows: (string | number)[][] = [];

    rList.forEach((r) => {
      r.items.forEach((item) => {
        const catLabel = getItemCategoryDisplayLabel(item);
        const isTaxExcluded = isNonShoppingCategory(item.category);
        const isSeparateLimit = item.category === 'liquor' || item.category === 'tobacco' || item.category === 'perfume';
        const taxRatePercent = isTaxExcluded || isSeparateLimit
          ? '-'
          : ((CATEGORY_TAX_RATES[item.category] ?? 0.15) * 100).toFixed(0) + '%';
        const isExcluded = item.excludedFromDuty || isTaxExcluded ? '제외' : '포함';

        dataRows.push([
          folderName,
          r.date || '',
          cleanStoreName(r.storeName) || '',
          item.name || '',
          item.quantity ?? 1,
          item.currency || 'USD',
          item.priceLocal ?? 0,
          item.priceUSD ?? 0,
          item.taxLocal ?? 0,
          catLabel,
          taxRatePercent,
          isExcluded
        ]);
      });
    });

    if (dataRows.length === 0) {
      setDirectAnalysisModal({
        type: 'error',
        message: '다운로드할 구매 내역 품목이 없습니다.',
      });
      return;
    }

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);

    // Set column widths for comfortable Excel readability
    worksheet['!cols'] = [
      { wch: 18 }, // 여행명
      { wch: 12 }, // 날짜
      { wch: 20 }, // 상점명
      { wch: 25 }, // 품목명
      { wch: 8 },  // 수량
      { wch: 8 },  // 통화
      { wch: 14 }, // 결제액
      { wch: 14 }, // 환산액(USD)
      { wch: 12 }, // 세금
      { wch: 18 }, // 품목분류
      { wch: 18 }, // 과세율
      { wch: 14 }  // 면세합산여부
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '구매내역');

    // 면세리포트 (기본 $800 초과 및 별도면세한도 주류/담배/향수 초과 예상세금·추징금 산출내역) 시트 추가
    const allFolderItems = rList.flatMap((r) => r.items);
    const dutyResult = calculateDuty(allFolderItems, exchangeRates?.KRW || 1380, exchangeRates as unknown as Partial<Record<string, number>>);

    const reportRows: (string | number)[][] = [
      ['[여행비서] 면세 리포트 및 예상 세금/추징금 산출내역', ''],
      ['여행 폴더명', folderName],
      ['적용 과세환율 (1 USD 기준)', `${(exchangeRates?.KRW || 1380).toLocaleString()}원`],
      ['', ''],
      ['■ 일반 면세 한도 ($800) 현황', ''],
      ['일반 물품 구매 합계 (USD)', `$${dutyResult.totalGeneralUSD.toFixed(2)}`],
      ['일반 물품 구매 합계 (KRW)', `${convertUSDToKRW(dutyResult.totalGeneralUSD).toLocaleString()}원`],
      ['일반 물품 과세 대상 금액', `$${dutyResult.generalTaxableUSD.toFixed(2)} (${dutyResult.generalTaxableKRW.toLocaleString()}원)`],
      ['상태', dutyResult.isOverLimit ? '한도 초과 (과세 대상)' : '면세 범위 내 안전'],
      ['', ''],
      ['■ 별도 면세 한도 품목 현황 (기본 $800와 독립 계산)', ''],
      [
        '주류 (기준: 2,000mL 이하 AND $400 이하)',
        `${dutyResult.liquor.totalBottles}병 (${dutyResult.liquor.totalMl}mL) / $${dutyResult.liquor.totalUSD.toFixed(2)} [${dutyResult.liquor.isOver ? '초과 (전액 과세)' : '면세'}]`
      ],
      [
        '담배 (기준: 200개비 / 1보루 이하)',
        `${dutyResult.tobacco.cartons}보루 (${dutyResult.tobacco.totalSticks}개비) [${dutyResult.tobacco.isOver ? `초과 (${dutyResult.tobacco.excessSticks}개비 과세)` : '면세'}]`
      ],
      [
        '향수 (기준: 100mL 이하, 병 단위 불가분)',
        `${dutyResult.perfume.totalMl}mL [${dutyResult.perfume.isOver ? `초과 (과세 ${dutyResult.perfume.taxableMl}mL)` : '면세'}]`
      ],
      ['', ''],
      ['■ 통합 예상 세금 및 자진신고 vs 미신고 추징금 비교', ''],
      ['총 과세 대상 금액 (KRW / USD)', `${dutyResult.taxableKRW.toLocaleString()}원 ($${dutyResult.taxableUSD.toFixed(2)})`],
      ['기본 산출세액 총합 (KRW / USD)', `${dutyResult.baseTaxKRW.toLocaleString()}원 ($${dutyResult.baseTaxUSD.toFixed(2)})`],
      ['자진신고 감면액 (관세 30%, 통합 20만원 한도)', `-${dutyResult.voluntaryDiscountKRW.toLocaleString()}원 ($${dutyResult.voluntaryDiscountUSD.toFixed(2)})`],
      ['자진신고 시 최종 납부세액', `${dutyResult.voluntaryTaxKRW.toLocaleString()}원 ($${dutyResult.voluntaryTaxUSD.toFixed(2)})`],
      ['미신고 가산세 (기본세액의 40%)', `+${dutyResult.penaltySurchargeKRW.toLocaleString()}원 ($${dutyResult.penaltySurchargeUSD.toFixed(2)})`],
      ['미신고 적발 시 최종 추징금 (140%)', `${dutyResult.unreportedPenaltyTaxKRW.toLocaleString()}원 ($${dutyResult.unreportedPenaltyTaxUSD.toFixed(2)})`],
      ['자진신고 시 절감액', `+${dutyResult.savedByVoluntaryKRW.toLocaleString()}원 절약`],
      ['', ''],
      ['■ 항목별 과세 근거 및 세액 분해 상세', '', '', '', '', ''],
      ['과세 항목 (근거)', '품목 분류', '과세 대상 금액(원)', '기본 산출세액(원)', '자진신고 감면액(관세 30%)', '미신고 가산세(40%)', '세부 산출 내역']
    ];

    if (dutyResult.categoryDetails.length === 0) {
      reportRows.push(['과세 대상 없음 (면세 한도 내)', '-', 0, 0, 0, 0, '-']);
    } else {
      dutyResult.categoryDetails.forEach((detail) => {
        reportRows.push([
          detail.basisText,
          detail.label,
          detail.taxableAmountKRW,
          detail.baseTaxKRW,
          detail.voluntaryDiscountKRW,
          detail.unreportedSurchargeKRW,
          (detail.subTaxDetails || []).join(' / ')
        ]);
      });
    }

    const reportSheet = XLSX.utils.aoa_to_sheet(reportRows);
    reportSheet['!cols'] = [
      { wch: 36 },
      { wch: 26 },
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
      { wch: 18 },
      { wch: 50 }
    ];
    XLSX.utils.book_append_sheet(workbook, reportSheet, '면세리포트_세금산출');

    const safeFolderName = folderName.replace(/[/\\?%*:|"<>]/g, '_');
    XLSX.writeFile(workbook, `${safeFolderName}_구매내역.xlsx`);
  };

  // Group all receipts by folder for Tab 1
  const folderReceiptsMap: Record<string, Receipt[]> = {};
  folders.forEach(f => {
    folderReceiptsMap[f] = [];
  });
  receipts.forEach(r => {
    const f = r.folderName || selectedFolder;
    if (!folderReceiptsMap[f]) {
      folderReceiptsMap[f] = [];
    }
    folderReceiptsMap[f].push(r);
  });

  // ============================================================================
  // [소비유형별] 탭 (2번째 탭) & [면세품목별] 탭 (3번째 탭) 데이터 집계 로직
  // ============================================================================

  // 화폐별 금액 포맷팅 헬퍼 (천 단위 콤마 필수 적용)
  const formatLocalCurrencyPrice = (amount: number, currency: string = 'USD'): string => {
    const isForeignDecimal = !['KRW', 'JPY', 'VND', 'IDR', 'TWD'].includes(currency);
    const raw = Number(amount) || 0;
    return isForeignDecimal && !Number.isInteger(raw)
      ? raw.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : raw.toLocaleString('en-US');
  };

  // 글자 수에 따른 유동 폰트 크기 반환 헬퍼 (금액/환산액/세금 잘림 및 넘침 방지)
  const getFluidTextSizeClass = (text: string, variant: 'amount' | 'sub'): string => {
    const len = text.length;
    if (variant === 'amount') {
      if (len >= 18) return 'text-[11px] tracking-tighter';
      if (len >= 14) return 'text-xs tracking-tight';
      return 'text-[13.5px] sm:text-sm';
    }
    if (len >= 24) return 'text-[9px] tracking-tighter';
    if (len >= 18) return 'text-[10px] tracking-tight';
    return 'text-[11px]';
  };

  // 영수증 1건의 통화별 세금 합계 추출 (대분류·중분류·소분류 간 정합성 보장)
  const getReceiptTaxByCurrency = (receipt: Receipt): Record<string, number> => {
    const taxMap: Record<string, number> = {};
    let hasItemTax = false;
    receipt.items.forEach((it) => {
      const curr = it.currency || 'USD';
      const tLocal = Number(it.taxLocal) || 0;
      if (tLocal > 0) {
        taxMap[curr] = (taxMap[curr] || 0) + tLocal;
        hasItemTax = true;
      }
    });
    if (!hasItemTax && typeof receipt.totalTax === 'number' && receipt.totalTax > 0) {
      const primaryCurr = receipt.items[0]?.currency || 'USD';
      taxMap[primaryCurr] = receipt.totalTax;
    }
    return taxMap;
  };

  // 화폐 단위(코드) 기준 줄바꿈 및 자릿수에 따른 동적 폰트 축소 렌더러
  const renderCurrencyLines = (byCurrencyMap: Record<string, number>, textColorClass: string) => {
    const entries = Object.entries(byCurrencyMap).filter(([, amt]) => amt > 0);
    if (entries.length === 0) {
      return (
        <span className={`font-black mt-0.5 text-[20px] sm:text-[23px] leading-tight ${textColorClass}`}>
          0
        </span>
      );
    }
    const formattedLines = entries.map(([curr, amt]) => `${curr} ${formatLocalCurrencyPrice(amt, curr)}`);
    const maxLen = Math.max(...formattedLines.map((s) => s.length));
    const sizeClass =
      entries.length >= 3 || maxLen > 18
        ? 'text-[13px] sm:text-[15px]'
        : entries.length === 2 || maxLen > 13
        ? 'text-[15px] sm:text-[17px]'
        : 'text-[19px] sm:text-[22px]';

    return (
      <div className={`font-black mt-0.5 flex flex-col items-end leading-tight tracking-tight max-w-full ${sizeClass} ${textColorClass}`}>
        {formattedLines.map((line, i) => (
          <span key={i} className="whitespace-nowrap">
            {line}
          </span>
        ))}
      </div>
    );
  };

  // 1) [소비유형별] 탭 (2번째 탭): 쇼핑 + 비쇼핑 전체 지출내역 총 합계 및 6개 고정 카테고리 집계
  type ConsumptionTypeKey = 'shopping' | 'food' | 'transportation' | 'accommodation' | 'activity' | 'etc';
  const CONSUMPTION_CATEGORIES: { key: ConsumptionTypeKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'shopping', label: '쇼핑', icon: ShoppingBag },
    { key: 'food', label: '식비', icon: Utensils },
    { key: 'transportation', label: '교통비', icon: TrainFront },
    { key: 'accommodation', label: '숙박비', icon: BedDouble },
    { key: 'activity', label: '액티비티', icon: Ticket },
    { key: 'etc', label: '기타', icon: MoreHorizontal },
  ];

  const resolveConsumptionType = (cat?: ProductCategory | string): ConsumptionTypeKey => {
    if (cat === 'restaurant' || cat === 'food' || cat === '음식점' || cat === '식비') return 'food';
    if (cat === 'transportation' || cat === '교통비') return 'transportation';
    if (cat === 'accommodation' || cat === '숙박비') return 'accommodation';
    if (cat === 'activity' || cat === '액티비티') return 'activity';
    if (cat === 'etc' || cat === '기타') return 'etc';
    return 'shopping';
  };

  let folderAllSpendingTotalUSD = 0;
  const folderAllSpendingByCurrency: Record<string, number> = {};

  interface ReceiptStoreBucket {
    receiptId: string;
    receipt: Receipt;
    isAiExtracted: boolean;
    storeName: string;
    date: string;
    createdAt: number;
    totalUSD: number;
    byCurrency: Record<string, number>;
    totalQuantity: number;
    items: ProductItem[];
  }

  type ConsumptionGroupData = {
    totalUSD: number;
    byCurrency: Record<string, number>;
    itemCount: number;
    receiptIds: Set<string>;
    dates: Record<
      string,
      {
        totalUSD: number;
        byCurrency: Record<string, number>;
        receiptIds: Set<string>;
        receiptsMap: Record<string, ReceiptStoreBucket>;
        items: { storeName: string; item: ProductItem; date: string }[];
      }
    >;
  };

  const consumptionSummaryMap: Record<ConsumptionTypeKey, ConsumptionGroupData> = {
    shopping: { totalUSD: 0, byCurrency: {}, itemCount: 0, receiptIds: new Set(), dates: {} },
    food: { totalUSD: 0, byCurrency: {}, itemCount: 0, receiptIds: new Set(), dates: {} },
    transportation: { totalUSD: 0, byCurrency: {}, itemCount: 0, receiptIds: new Set(), dates: {} },
    accommodation: { totalUSD: 0, byCurrency: {}, itemCount: 0, receiptIds: new Set(), dates: {} },
    activity: { totalUSD: 0, byCurrency: {}, itemCount: 0, receiptIds: new Set(), dates: {} },
    etc: { totalUSD: 0, byCurrency: {}, itemCount: 0, receiptIds: new Set(), dates: {} },
  };

  // '기타' 품목분류 중 수기 입력된 분류명별 집계 맵 (수기 입력 없으면 '기타')
  const etcCustomSummaryMap: Record<string, ConsumptionGroupData> = {};

  // 2) [면세품목별] 탭 (3번째 탭): 비쇼핑 5개 항목(숙박비, 식비, 교통비, 액티비티, 기타) 및 면세제외 항목을 제외한 쇼핑 품목분류별 집계
  let folderDutyIncludedTotalUSD = 0;
  const folderDutyIncludedByCurrency: Record<string, number> = {};

  const SHOPPING_DUTY_CATEGORY_ORDER: ProductCategory[] = [
    'liquor',
    'tobacco',
    'perfume',
    'cosmetics_general',
    'clothing_shoes',
    'jewelry',
    'luxury_watch_bag',
    'fur',
    'deer_antler',
  ];

  const dutyCategorySummaryMap: Record<
    string,
    {
      catKey: ProductCategory;
      label: string;
      totalUSD: number;
      byCurrency: Record<string, number>;
      receiptIds: Set<string>;
      items: { date: string; storeName: string; item: ProductItem }[];
      dates: Record<
        string,
        {
          totalUSD: number;
          byCurrency: Record<string, number>;
          receiptIds: Set<string>;
          receiptsMap: Record<string, ReceiptStoreBucket>;
          items: { storeName: string; item: ProductItem; date: string }[];
        }
      >;
    }
  > = {};

  filteredReceipts.forEach((r: Receipt) => {
    const d = r.date || '날짜 미상';
    const receiptCurrency = r.items[0]?.currency || 'USD';
    const cleanStore = cleanStoreName(r.storeName) || '상호명 미상';
    const rCreatedAt = typeof r.createdAt === 'number' ? r.createdAt : 0;
    const isAiExtracted =
      r.inputType === 'ai' ||
      (r.inputType !== 'manual' &&
        (!!r.imageUrl ||
          (r.id !== 'sample-receipt-1' && !r.items?.[0]?.id?.startsWith('manual-item-'))));

    r.items.forEach((item: ProductItem) => {
      const curr = item.currency || receiptCurrency;
      const priceLocal = Number(item.priceLocal) || 0;
      const priceUSD = Number(item.priceUSD) || 0;
      const itemQty = Math.max(1, Math.floor(Number(item.quantity) || 1));

      // (A) 소비유형별 탭 전체 합산 (쇼핑 + 비쇼핑 전체)
      folderAllSpendingTotalUSD += priceUSD;
      folderAllSpendingByCurrency[curr] = (folderAllSpendingByCurrency[curr] || 0) + priceLocal;

      const cType = resolveConsumptionType(item.category);
      const cGroup = consumptionSummaryMap[cType];
      cGroup.totalUSD += priceUSD;
      cGroup.byCurrency[curr] = (cGroup.byCurrency[curr] || 0) + priceLocal;
      cGroup.itemCount += 1;
      cGroup.receiptIds.add(r.id);

      if (!cGroup.dates[d]) {
        cGroup.dates[d] = { totalUSD: 0, byCurrency: {}, receiptIds: new Set(), receiptsMap: {}, items: [] };
      }
      const cDateObj = cGroup.dates[d];
      cDateObj.totalUSD += priceUSD;
      cDateObj.byCurrency[curr] = (cDateObj.byCurrency[curr] || 0) + priceLocal;
      cDateObj.receiptIds.add(r.id);
      cDateObj.items.push({ storeName: cleanStore, item, date: d });

      if (!cDateObj.receiptsMap[r.id]) {
        cDateObj.receiptsMap[r.id] = {
          receiptId: r.id,
          receipt: r,
          isAiExtracted,
          storeName: cleanStore,
          date: d,
          createdAt: rCreatedAt,
          totalUSD: 0,
          byCurrency: {},
          totalQuantity: 0,
          items: [],
        };
      }
      cDateObj.receiptsMap[r.id].totalUSD += priceUSD;
      cDateObj.receiptsMap[r.id].byCurrency[curr] = (cDateObj.receiptsMap[r.id].byCurrency[curr] || 0) + priceLocal;
      cDateObj.receiptsMap[r.id].totalQuantity += itemQty;
      cDateObj.receiptsMap[r.id].items.push(item);

      // '기타' 항목은 수기 입력된 분류명(없으면 '기타')별로도 별도 집계
      if (cType === 'etc') {
        const etcDisplayLabel = getItemCategoryDisplayLabel(item) || '기타';
        if (!etcCustomSummaryMap[etcDisplayLabel]) {
          etcCustomSummaryMap[etcDisplayLabel] = {
            totalUSD: 0,
            byCurrency: {},
            itemCount: 0,
            receiptIds: new Set(),
            dates: {},
          };
        }
        const eGroup = etcCustomSummaryMap[etcDisplayLabel];
        eGroup.totalUSD += priceUSD;
        eGroup.byCurrency[curr] = (eGroup.byCurrency[curr] || 0) + priceLocal;
        eGroup.itemCount += 1;
        eGroup.receiptIds.add(r.id);

        if (!eGroup.dates[d]) {
          eGroup.dates[d] = { totalUSD: 0, byCurrency: {}, receiptIds: new Set(), receiptsMap: {}, items: [] };
        }
        const eDateObj = eGroup.dates[d];
        eDateObj.totalUSD += priceUSD;
        eDateObj.byCurrency[curr] = (eDateObj.byCurrency[curr] || 0) + priceLocal;
        eDateObj.receiptIds.add(r.id);
        eDateObj.items.push({ storeName: cleanStore, item, date: d });

        if (!eDateObj.receiptsMap[r.id]) {
          eDateObj.receiptsMap[r.id] = {
            receiptId: r.id,
            receipt: r,
            isAiExtracted,
            storeName: cleanStore,
            date: d,
            createdAt: rCreatedAt,
            totalUSD: 0,
            byCurrency: {},
            totalQuantity: 0,
            items: [],
          };
        }
        eDateObj.receiptsMap[r.id].totalUSD += priceUSD;
        eDateObj.receiptsMap[r.id].byCurrency[curr] = (eDateObj.receiptsMap[r.id].byCurrency[curr] || 0) + priceLocal;
        eDateObj.receiptsMap[r.id].totalQuantity += itemQty;
        eDateObj.receiptsMap[r.id].items.push(item);
      }

      // (B) 면세품목별 탭 합산 (비쇼핑 5개 항목 및 excludedFromDuty 제외)
      if (item.excludedFromDuty || isNonShoppingCategory(item.category)) return;

      folderDutyIncludedTotalUSD += priceUSD;
      folderDutyIncludedByCurrency[curr] = (folderDutyIncludedByCurrency[curr] || 0) + priceLocal;

      // 하위호환 'bags'는 'cosmetics_general'(일반(화장품,가방 포함))로 통합
      const normalizedCat: ProductCategory = item.category === 'bags' ? 'cosmetics_general' : item.category;
      const catLabel = CATEGORY_LABELS[normalizedCat] || String(normalizedCat);

      if (!dutyCategorySummaryMap[normalizedCat]) {
        dutyCategorySummaryMap[normalizedCat] = {
          catKey: normalizedCat,
          label: catLabel,
          totalUSD: 0,
          byCurrency: {},
          receiptIds: new Set(),
          items: [],
          dates: {},
        };
      }
      const dCatGroup = dutyCategorySummaryMap[normalizedCat];
      dCatGroup.totalUSD += priceUSD;
      dCatGroup.byCurrency[curr] = (dCatGroup.byCurrency[curr] || 0) + priceLocal;
      dCatGroup.receiptIds.add(r.id);
      dCatGroup.items.push({
        date: d,
        storeName: cleanStore,
        item,
      });

      if (!dCatGroup.dates[d]) {
        dCatGroup.dates[d] = { totalUSD: 0, byCurrency: {}, receiptIds: new Set(), receiptsMap: {}, items: [] };
      }
      const dDateObj = dCatGroup.dates[d];
      dDateObj.totalUSD += priceUSD;
      dDateObj.byCurrency[curr] = (dDateObj.byCurrency[curr] || 0) + priceLocal;
      dDateObj.receiptIds.add(r.id);
      dDateObj.items.push({ storeName: cleanStore, item, date: d });

      if (!dDateObj.receiptsMap[r.id]) {
        dDateObj.receiptsMap[r.id] = {
          receiptId: r.id,
          receipt: r,
          isAiExtracted,
          storeName: cleanStore,
          date: d,
          createdAt: rCreatedAt,
          totalUSD: 0,
          byCurrency: {},
          totalQuantity: 0,
          items: [],
        };
      }
      dDateObj.receiptsMap[r.id].totalUSD += priceUSD;
      dDateObj.receiptsMap[r.id].byCurrency[curr] = (dDateObj.receiptsMap[r.id].byCurrency[curr] || 0) + priceLocal;
      dDateObj.receiptsMap[r.id].totalQuantity += itemQty;
      dDateObj.receiptsMap[r.id].items.push(item);
    });
  });

  // 실제 결제 내역이 존재하는 쇼핑 품목분류만 정렬하여 추출
  const activeDutyCategoryKeys = SHOPPING_DUTY_CATEGORY_ORDER.filter(
    (k) => dutyCategorySummaryMap[k] && dutyCategorySummaryMap[k].items.length > 0
  );

  // 국가별 사후환급 기준 계산 함수 (개별영수증목록 상단 예상환급액 박스용)
  // 1. KRW(원화) 통화 및 비쇼핑 5개 항목은 예상 환급액 합산 대상에서 제외.
  // 2. 14개국 기준 목록(REFUND_MINIMUMS)에 없는 국가는 '-' 및 '사후환급여부 확인 필요' 반환.
  // 3. 동일일자 합산 국가(일본·태국·베트남·대만·중국·싱가포르·프랑스·이탈리아·독일·오스트리아·스위스)는
  //    동일 날짜(싱가포르는 동일 날짜+동일 매장 우선) 기준으로 합산하여 최소 결제 한도 충족 여부를 판정.
  // 4. 단건 기준 국가(인도네시아·UAE·호주)는 영수증 개별 결제액 기준으로 최소 결제 한도 충족 여부를 판정.
  // 5. 기준 충족 건에 한해 국가별 실수령액 추정 계산식을 적용하여 현지 통화 기준 예상환급액 합산.
  const calculateRefundStatus = () => {
    const rList = folderReceiptsMap[selectedFolder] || [];

    // Determine country info from folder name or receipts
    const folderText = `${selectedFolder} ${rList[0]?.country || ''} ${rList[0]?.city || ''}`;
    const upperFolderText = folderText.toUpperCase();

    const matchedRule = REFUND_MINIMUMS.find((rule) =>
      rule.match.some((keyword) => upperFolderText.includes(keyword.toUpperCase()))
    );

    // 1. 미등록/불명확 국가: 기준 목록에 없는 국가인 경우 무조건 '-' 및 '사후환급여부 확인 필요' 반환
    if (!matchedRule) {
      return { isUnknownOrNonRefundable: true, amountStr: '-' };
    }

    if (rList.length === 0) {
      return { isUnknownOrNonRefundable: false, amountStr: '0' };
    }

    // 통화별 실수령 예상 환급액 누적 맵
    const refundByCurrency: Record<string, number> = {};

    // 합산 버킷 생성: 동일일자 / 동일일자+매장(싱가포르) / 단건(인도네시아·UAE·호주)
    const buckets: Record<
      string,
      { currency: string; totalAmount: number; items: ProductItem[] }
    > = {};

    rList.forEach((receipt) => {
      // 비쇼핑 5개 항목('식비', '교통비', '숙박비', '액티비티', '기타') 및 KRW(원화) 통화 품목은 환급 대상에서 완전 제외
      const eligibleItems = receipt.items.filter(
        (it) => !isNonShoppingCategory(it.category) && it.currency !== 'KRW' && (Number(it.priceLocal) || 0) > 0
      );
      if (eligibleItems.length === 0) return;

      const receiptDate = receipt.date || 'unknown-date';
      const rawStoreName = (receipt.storeName || '').trim();
      const cleanedStore = rawStoreName ? cleanStoreName(rawStoreName) : '';
      const normalizedStore =
        cleanedStore && cleanedStore !== '상점' && cleanedStore !== '상호명 미상'
          ? cleanedStore.toLowerCase().replace(/\s+/g, '')
          : '';

      // 영수증 내 품목별 통화 기준으로 그룹화하여 버킷에 적재
      eligibleItems.forEach((item) => {
        const curr = item.currency || matchedRule.currency;
        if (curr === 'KRW') return;

        let bucketKey = '';
        if (matchedRule.aggregation === 'single') {
          bucketKey = `${receipt.id}__${curr}`;
        } else if (matchedRule.aggregation === 'same_day_store') {
          bucketKey = normalizedStore
            ? `${receiptDate}__${normalizedStore}__${curr}`
            : `${receiptDate}__${curr}`;
        } else {
          // same_day
          bucketKey = `${receiptDate}__${curr}`;
        }

        if (!buckets[bucketKey]) {
          buckets[bucketKey] = { currency: curr, totalAmount: 0, items: [] };
        }
        buckets[bucketKey].totalAmount += Number(item.priceLocal) || 0;
        buckets[bucketKey].items.push(item);
      });
    });

    // 각 버킷별로 국가 최소 결제 한도 충족 여부 판정 후 실수령액 계산식 적용
    Object.values(buckets).forEach((bucket) => {
      // 일본은 가능 시 세전 기준 환산 금액으로 최소 결제 한도(JPY 5,000) 충족 여부 판정
      const thresholdAmount =
        matchedRule.code === 'JP'
          ? bucket.items.reduce((sum, it) => {
              const p = Number(it.priceLocal) || 0;
              if (p <= 0) return sum;
              const explicitTax = Number(it.taxLocal) || 0;
              if (explicitTax > 0 && explicitTax < p) {
                return sum + (p - explicitTax);
              }
              const taxDivisor = isJapanFoodBeverageItem(it) ? 1.08 : 1.1;
              return sum + p / taxDivisor;
            }, 0)
          : bucket.totalAmount;

      if (thresholdAmount >= matchedRule.minAmount) {
        const netRefund = computeCountryNetRefund(
          matchedRule.code,
          bucket.totalAmount,
          bucket.items
        );
        if (netRefund > 0) {
          refundByCurrency[bucket.currency] =
            (refundByCurrency[bucket.currency] || 0) + netRefund;
        }
      }
    });

    const entries = Object.entries(refundByCurrency).filter(
      ([curr, val]) => curr !== 'KRW' && val > 0
    );
    // 2. 기준 금액 미달 (또는 KRW만 있는 경우): 예상환급액 자리에 '0' 표시
    if (entries.length === 0) {
      return { isUnknownOrNonRefundable: false, amountStr: '0' };
    }

    // 3. 부분/전체 충족: 현지 통화별 포맷/반올림 규칙에 맞춰 표시
    const formatted = entries
      .map(([curr, val]) => {
        const safeVal = Math.max(0, val);
        if (['JPY', 'VND', 'IDR', 'TWD', 'THB'].includes(curr)) {
          return `${curr} ${Math.round(safeVal).toLocaleString('en-US')}`;
        }
        return `${curr} ${safeVal.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`;
      })
      .join(' / ');

    return {
      isUnknownOrNonRefundable: false,
      amountStr: formatted,
    };
  };

  const refundStatus = calculateRefundStatus();

  return (
    <div className="px-2.5 sm:px-3 pt-1 space-y-3 pb-24">
      {/* Top Header - 모든 서브 화면 1px 오차 없이 통일 */}
      <div className="relative flex items-center justify-center min-h-[32px] px-16">
        <h2 className="text-[17px] sm:text-[18px] font-extrabold tracking-tight text-gray-900 dark:text-white flex items-center justify-center gap-1.5 whitespace-nowrap">
          <FileText className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>구매목록 확인 / 수정</span>
        </h2>
        <button
          onClick={() => setShowAddReceiptChoiceModal(true)}
          className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold flex items-center gap-0.5 shadow-xs hover:bg-blue-700 active:scale-95 transition-all whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" /> 영수증 추가
        </button>
      </div>

      {/* Tabs: 개별영수증 | 소비유형별 | 면세품목별 */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-2xl">
        <button
          onClick={() => setActiveTab('individual')}
          className={`py-2 px-1 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'individual'
              ? 'bg-white dark:bg-gray-700 text-emerald-600 dark:text-emerald-400 shadow-xs'
              : 'text-gray-500 dark:text-gray-400'
          }`}
        >
          <Folder className="w-3.5 h-3.5 shrink-0" />
          <span>개별영수증</span>
        </button>
        <button
          onClick={() => setActiveTab('byConsumption')}
          className={`py-2 px-1 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'byConsumption'
              ? 'bg-white dark:bg-gray-700 text-[#724bb7] dark:text-[#b79cf0] shadow-xs'
              : 'text-gray-500 dark:text-gray-400'
          }`}
        >
          <PieChart className="w-3.5 h-3.5 shrink-0" />
          <span>소비유형별</span>
        </button>
        <button
          onClick={() => setActiveTab('byDate')}
          className={`py-2 px-1 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'byDate'
              ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-xs'
              : 'text-gray-500 dark:text-gray-400'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
          <span>면세품목별</span>
        </button>
      </div>

      {/* Content for Tab 1: 개별영수증 (목적: 현지 사후환급 관리 - 녹색 컨셉) */}
      {activeTab === 'individual' && (
        <div className="space-y-2.5">
          {/* 상단 예상환급액 박스: 3개 탭 모두 동일한 박스 높이(min-h-[96px]) 및 초록색(emerald) 컨셉 통일 */}
          <div className="relative z-30 min-h-[96px] py-2.5 px-2 rounded-2xl bg-gradient-to-r from-emerald-50/90 to-teal-50/80 dark:from-emerald-950/40 dark:to-teal-950/30 border border-emerald-200/70 dark:border-emerald-900/50 shadow-xs flex flex-col justify-between gap-1">
            <div className="w-full flex items-start justify-between gap-1.5">
              {/* 좌측: 폴더 선택 박스(녹색 아이콘) - 3개 탭 동일 위치 고정 + 초과 시 폰트 자동 축소 */}
              <div className="relative z-40 flex items-center min-w-0 max-w-[58%] mt-1.5">
                <FolderSelect className="max-w-full" theme="emerald" fitLongLabel={true} />
              </div>

              {/* 우측: 고정 우측 정렬된 예상 환급액 */}
              <div className="text-right flex flex-col items-end min-w-0 flex-1 pl-0.5 overflow-hidden">
                <div className="flex items-center justify-end gap-1 flex-wrap">
                  <span className="text-[11px] sm:text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1 shrink-0">
                    <Coins className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> 예상 환급액
                  </span>
                </div>
                <span className={`font-black mt-0.5 truncate max-w-full tracking-tight leading-tight ${
                  refundStatus.amountStr.length > 16
                    ? 'text-[16px] sm:text-[18px]'
                    : 'text-[19px] sm:text-[22px]'
                } ${!refundStatus.isUnknownOrNonRefundable ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500'}`}>
                  {refundStatus.amountStr}
                </span>
              </div>
            </div>

            {/* 하단 분리 행: 좌측 엑셀 다운로드 / 우측 회색 안내 문구 (폴더명 영역과 겹침 방지) */}
            <div className="w-full flex items-center justify-between gap-2">
              <div className="shrink-0">
                {folders.length > 0 && (
                  <button
                    onClick={() => {
                      const rList = folderReceiptsMap[selectedFolder] || [];
                      handleExportExcel(selectedFolder, rList);
                    }}
                    title="선택된 폴더 구매내역 엑셀 다운로드"
                    className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] flex items-center gap-1 transition-colors shadow-xs active:scale-95 shrink-0"
                  >
                    <Download className="w-3 h-3" />
                    <span>엑셀 다운로드</span>
                  </button>
                )}
              </div>
              <p className="text-[9px] sm:text-[10px] text-gray-500 dark:text-gray-400 font-medium leading-tight text-right whitespace-nowrap tracking-tight min-w-0 truncate">
                {refundStatus.isUnknownOrNonRefundable
                  ? '사후환급여부 확인 필요'
                  : '평균 환급 대행수수료를 차감한 예상 수령액입니다.'}
              </p>
            </div>
          </div>

          {/* 폴더선택박스와 영수증 목록 표시부 사이 30일 보관 안내 문구 */}
          <p className="text-[11px] font-bold text-rose-500 dark:text-rose-400 px-1 text-left">
            영수증 내역은 최초 저장일로부터 30일 이후 자동 삭제됩니다.
          </p>

          {folders.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-gray-800 rounded-3xl border border-gray-100 dark:border-gray-700">
              <Folder className="w-10 h-10 text-gray-300 dark:text-gray-600 mx-auto mb-2" />
              <p className="text-sm font-bold text-gray-600 dark:text-gray-300">생성된 여행 폴더가 없습니다.</p>
              <p className="text-xs text-gray-400 mt-1">영수증을 촬영하면 여행별 폴더가 자동 생성됩니다.</p>
            </div>
          ) : (
            // 선택된 여행 폴더(selectedFolder)만 필터링하여 표시
            (folders.includes(selectedFolder) ? [selectedFolder] : folders).map((folderName) => {
              const rList = folderReceiptsMap[folderName] || [];
              const folderTotalUSD = rList.reduce((acc, r) => acc + (r.totalUSD || 0), 0);
              const isSelected = selectedFolder === folderName;
              const isCollapsed = !!collapsedFolders[folderName];
              const sortOrder = individualFolderDateSort[folderName] || 'asc'; // 기본 오름차순

              // Calculate totals in original/local currency, receipt tax sum (all receipts, country-agnostic) & group by date
              const totalsByCurrency: Record<string, number> = {};
              const folderTaxByCurrency: Record<string, number> = {};
              const dateGroupsMap: Record<
                string,
                {
                  totalUSD: number;
                  byCurrency: Record<string, number>;
                  taxByCurrency: Record<string, number>;
                  receipts: Receipt[];
                }
              > = {};

              rList.forEach((r) => {
                const d = r.date || '날짜 미상';
                if (!dateGroupsMap[d]) {
                  dateGroupsMap[d] = { totalUSD: 0, byCurrency: {}, taxByCurrency: {}, receipts: [] };
                }
                dateGroupsMap[d].receipts.push(r);
                dateGroupsMap[d].totalUSD += r.totalUSD || 0;

                r.items.forEach((it) => {
                  const curr = it.currency || 'USD';
                  const pLocal = Number(it.priceLocal) || 0;
                  totalsByCurrency[curr] = (totalsByCurrency[curr] || 0) + pLocal;
                  dateGroupsMap[d].byCurrency[curr] = (dateGroupsMap[d].byCurrency[curr] || 0) + pLocal;
                });

                const rTaxMap = getReceiptTaxByCurrency(r);
                Object.entries(rTaxMap).forEach(([curr, tAmt]) => {
                  if (tAmt > 0) {
                    folderTaxByCurrency[curr] = (folderTaxByCurrency[curr] || 0) + tAmt;
                    dateGroupsMap[d].taxByCurrency[curr] = (dateGroupsMap[d].taxByCurrency[curr] || 0) + tAmt;
                  }
                });
              });

              const currencyEntries = Object.entries(totalsByCurrency);
              const folderTaxEntries = Object.entries(folderTaxByCurrency).filter(([, amt]) => amt > 0);
              const folderKrwText = `≈ ${convertUSDToKRW(folderTotalUSD).toLocaleString()}원`;
              const sortedDateKeys = Object.keys(dateGroupsMap).sort((a, b) =>
                sortOrder === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
              );

              return (
                <div 
                  key={folderName}
                  className={`bg-white dark:bg-gray-800 rounded-3xl border transition-all overflow-hidden ${
                    isSelected 
                      ? 'border-emerald-500/60 shadow-md ring-1 ring-emerald-500/20' 
                      : 'border-gray-100 dark:border-gray-700 shadow-xs'
                  }`}
                >
                  {/* Folder Header Banner (대분류: 폴더명 / 하단 영수증 건수 + 정렬 버튼 / 우측 영수증 합계) */}
                  <div 
                    onClick={() => {
                      setSelectedFolder(folderName);
                      toggleFolderCollapse(folderName);
                    }}
                    className="px-2 py-2 sm:px-2.5 bg-emerald-50/40 dark:bg-gray-900/60 flex items-center justify-between gap-1.5 cursor-pointer hover:bg-emerald-50/70 dark:hover:bg-gray-900 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isSelected 
                          ? 'bg-emerald-600 text-white shadow-xs' 
                          : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                      }`}>
                        {isCollapsed ? <Folder className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1 text-left">
                        <div className="flex items-center gap-1 min-w-0">
                          <h4 className="text-[13px] sm:text-sm font-extrabold text-gray-900 dark:text-white tracking-tight truncate">
                            {folderName}
                          </h4>
                          {rList.length > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIndividualFolderDateSort((prev) => ({
                                  ...prev,
                                  [folderName]: sortOrder === 'asc' ? 'desc' : 'asc',
                                }));
                                if (isCollapsed) {
                                  toggleFolderCollapse(folderName);
                                }
                              }}
                              title={sortOrder === 'asc' ? '날짜/시간 오름차순(과거→최신)' : '날짜/시간 내림차순(최신→과거)'}
                              className="w-5 h-5 rounded-md bg-emerald-100/80 hover:bg-emerald-200/70 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-800 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                            >
                              <ArrowUpDown className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 leading-none shrink-0 whitespace-nowrap">
                            {rList.length.toLocaleString()}건
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <div className="text-right">
                        {currencyEntries.length === 0 ? (
                          <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">0</span>
                        ) : (
                          <div className="font-black text-emerald-600 dark:text-emerald-400 flex flex-col items-end leading-tight tabular-nums">
                            {currencyEntries.map(([curr, amt]) => {
                              const lineText = `${curr} ${formatLocalCurrencyPrice(amt, curr)}`;
                              return (
                                <span key={curr} className={`whitespace-nowrap ${getFluidTextSizeClass(lineText, 'amount')}`}>
                                  {lineText}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        {currencyEntries.length > 0 && (
                          <p className={`${getFluidTextSizeClass(folderKrwText, 'sub')} text-gray-400 font-medium leading-tight whitespace-nowrap tabular-nums`}>
                            {folderKrwText}
                          </p>
                        )}
                        {folderTaxEntries.length > 0 && (
                          <div className="text-gray-400 font-medium flex flex-col items-end leading-tight tabular-nums">
                            {folderTaxEntries.map(([curr, taxAmt]) => {
                              const taxText = `세금 ${curr} ${formatLocalCurrencyPrice(taxAmt, curr)}`;
                              return (
                                <span key={curr} className={`whitespace-nowrap ${getFluidTextSizeClass(taxText, 'sub')}`}>
                                  {taxText}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="text-gray-400">
                        {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                      </div>
                    </div>
                  </div>

                  {/* 1단계 드릴다운: 날짜 / 영수증건수 / 결제액합계 목록 */}
                  {!isCollapsed && (
                    <div className="px-2.5 pb-2.5 pt-2 bg-emerald-50/25 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700/60 space-y-1.5">
                      {sortedDateKeys.length === 0 ? (
                        <div className="py-5 text-center text-xs text-gray-400">
                          이 폴더에 등록된 영수증이 없습니다.
                        </div>
                      ) : (
                        sortedDateKeys.map((dateStr) => {
                          const dGroup = dateGroupsMap[dateStr];
                          const dateExpandKey = `${folderName}__${dateStr}`;
                          const isDateExpanded = !!expandedIndividualDates[dateExpandKey];
                          const dCurrEntries = Object.entries(dGroup.byCurrency);
                          const dTaxEntries = Object.entries(dGroup.taxByCurrency).filter(([, amt]) => amt > 0);
                          const dKrwText = `≈ ${convertUSDToKRW(dGroup.totalUSD).toLocaleString()}원`;

                          // 날짜 내부 영수증 목록도 선택된 오름차순/내림차순(영수증 시간 createdAt 기준)으로 정렬
                          const sortedReceiptsInDate = [...dGroup.receipts].sort((a, b) => {
                            const tA = typeof a.createdAt === 'number' ? a.createdAt : 0;
                            const tB = typeof b.createdAt === 'number' ? b.createdAt : 0;
                            return sortOrder === 'asc' ? tA - tB : tB - tA;
                          });

                          return (
                            <div
                              key={dateStr}
                              className="rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700/70 overflow-hidden shadow-2xs"
                            >
                              {/* 날짜 행 (클릭 시 상점명/결제액 하위 목록 펼침) */}
                              <div
                                onClick={() =>
                                  setExpandedIndividualDates((prev) => ({
                                    ...prev,
                                    [dateExpandKey]: !prev[dateExpandKey],
                                  }))
                                }
                                className="px-2.5 py-2 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 cursor-pointer transition-all flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <span className="text-[13.5px] sm:text-sm font-extrabold text-gray-900 dark:text-white whitespace-nowrap tabular-nums">
                                    {dateStr}
                                  </span>
                                  <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 leading-none shrink-0 whitespace-nowrap">
                                    {dGroup.receipts.length.toLocaleString()}건
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <div className="text-right">
                                    <div className="font-black text-gray-900 dark:text-white flex flex-col items-end leading-tight tabular-nums">
                                      {dCurrEntries.map(([curr, amt]) => {
                                        const lineText = `${curr} ${formatLocalCurrencyPrice(amt, curr)}`;
                                        return (
                                          <span key={curr} className={`whitespace-nowrap ${getFluidTextSizeClass(lineText, 'amount')}`}>
                                            {lineText}
                                          </span>
                                        );
                                      })}
                                    </div>
                                    <p className={`${getFluidTextSizeClass(dKrwText, 'sub')} text-gray-400 font-medium leading-tight whitespace-nowrap tabular-nums`}>
                                      {dKrwText}
                                    </p>
                                    {dTaxEntries.length > 0 && (
                                      <div className="text-gray-400 font-medium flex flex-col items-end leading-tight tabular-nums">
                                        {dTaxEntries.map(([curr, taxAmt]) => {
                                          const taxText = `세금 ${curr} ${formatLocalCurrencyPrice(taxAmt, curr)}`;
                                          return (
                                            <span key={curr} className={`whitespace-nowrap ${getFluidTextSizeClass(taxText, 'sub')}`}>
                                              {taxText}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                  <div className="text-gray-400">
                                    {isDateExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                  </div>
                                </div>
                              </div>

                              {/* 2단계 드릴다운: 날짜 클릭 시 펼쳐지는 상점명 / 총 물품 수량 / 결제액 하위 목록 */}
                              {isDateExpanded && (
                                <div className="px-2 pb-2 pt-1.5 bg-emerald-50/20 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-700/50 space-y-1.5">
                                  {sortedReceiptsInDate.map((receipt) => {
                                    const isAiExtracted =
                                      receipt.inputType === 'ai' ||
                                      (receipt.inputType !== 'manual' &&
                                        (!!receipt.imageUrl ||
                                          (receipt.id !== 'sample-receipt-1' &&
                                            !receipt.items?.[0]?.id?.startsWith('manual-item-'))));

                                    const totalQty = receipt.items.reduce(
                                      (sum, it) => sum + Math.max(1, Math.floor(Number(it.quantity) || 1)),
                                      0
                                    );
                                    const receiptByCurr: Record<string, number> = {};
                                    receipt.items.forEach((it) => {
                                      const c = it.currency || 'USD';
                                      receiptByCurr[c] = (receiptByCurr[c] || 0) + (Number(it.priceLocal) || 0);
                                    });
                                    const rCurrEntries = Object.entries(receiptByCurr);
                                    const rTaxEntries = Object.entries(getReceiptTaxByCurrency(receipt)).filter(([, amt]) => amt > 0);
                                    const rKrwText = `≈ ${convertUSDToKRW(receipt.totalUSD || 0).toLocaleString()}원`;

                                    return (
                                      <div
                                        key={receipt.id}
                                        onClick={() =>
                                          setSelectedReceiptItemsPopup({
                                            theme: 'emerald',
                                            receiptId: receipt.id,
                                            date: receipt.date || dateStr,
                                            storeName: cleanStoreName(receipt.storeName) || '상호명 미상',
                                            items: receipt.items,
                                            allowReceiptEdit: true,
                                          })
                                        }
                                        className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-gray-800 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 border border-gray-100 dark:border-gray-700/60 hover:border-emerald-300 dark:hover:border-emerald-700 cursor-pointer transition-all flex items-center justify-between gap-2"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          {isAiExtracted ? (
                                            <div
                                              onClick={(e) => {
                                                if (receipt.imageUrl) {
                                                  e.stopPropagation();
                                                  setSelectedReceipt(receipt);
                                                }
                                              }}
                                              title={receipt.imageUrl ? 'AI 추출 영수증 (클릭 시 원본 이미지)' : 'AI 추출 영수증'}
                                              className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/60 flex items-center justify-center shrink-0 font-black text-[10px]"
                                            >
                                              AI
                                            </div>
                                          ) : (
                                            <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                              <ReceiptIcon className="w-3.5 h-3.5" />
                                            </div>
                                          )}
                                          <div className="min-w-0 text-left flex items-center gap-1.5 flex-wrap">
                                            <span className="text-[13.5px] sm:text-sm font-extrabold text-gray-900 dark:text-white truncate">
                                              {cleanStoreName(receipt.storeName) || '상호명 미상'}
                                            </span>
                                            <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 leading-none whitespace-nowrap shrink-0">
                                              {totalQty.toLocaleString()}개
                                            </span>
                                          </div>
                                        </div>

                                        <div className="text-right shrink-0 whitespace-nowrap">
                                          <div className="font-black text-emerald-600 dark:text-emerald-400 flex flex-col items-end leading-tight tabular-nums">
                                            {rCurrEntries.map(([curr, amt]) => {
                                              const lineText = `${curr} ${formatLocalCurrencyPrice(amt, curr)}`;
                                              return (
                                                <span key={curr} className={getFluidTextSizeClass(lineText, 'amount')}>
                                                  {lineText}
                                                </span>
                                              );
                                            })}
                                          </div>
                                          <p className={`${getFluidTextSizeClass(rKrwText, 'sub')} text-gray-400 font-medium leading-tight tabular-nums`}>
                                            {rKrwText}
                                          </p>
                                          {rTaxEntries.length > 0 && (
                                            <div className="text-gray-400 font-medium flex flex-col items-end leading-tight tabular-nums">
                                              {rTaxEntries.map(([curr, taxAmt]) => {
                                                const taxText = `세금 ${curr} ${formatLocalCurrencyPrice(taxAmt, curr)}`;
                                                return (
                                                  <span key={curr} className={getFluidTextSizeClass(taxText, 'sub')}>
                                                    {taxText}
                                                  </span>
                                                );
                                              })}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Content for Tab 2: 소비유형별 (2번째 탭 - 쇼핑 + 비쇼핑 6대 소비유형 총합 및 2단계 드릴다운) */}
      {activeTab === 'byConsumption' && (
        <div className="space-y-2.5">
          {/* 상단 폴더 선택 박스: 3개 탭 모두 동일한 높이(min-h-[96px]) 및 국가명·도시명 3글자+ 온전 표시 */}
          <div className="relative z-30 min-h-[96px] py-2.5 px-2 rounded-2xl bg-gradient-to-r from-[#f3effd] to-[#ebe4fa] dark:from-[#2c2147]/70 dark:to-[#221938]/70 border border-[#d6c8f5] dark:border-[#4b3878] shadow-xs flex flex-col justify-between gap-1.5">
            <div className="w-full flex items-start justify-between gap-1.5">
              <div className="relative z-40 flex items-center min-w-0 max-w-[58%] mt-1.5">
                <FolderSelect className="max-w-full" theme="purple" fitLongLabel={true} />
              </div>

              <div className="text-right flex flex-col items-end min-w-0 flex-1 pl-0.5 overflow-hidden">
                <div className="flex items-center justify-end gap-1 flex-wrap">
                  <span className="text-[11px] sm:text-xs font-bold text-[#6741ac] dark:text-[#bfa6f5] flex items-center gap-1 shrink-0">
                    <Coins className="w-3.5 h-3.5 text-[#724bb7] dark:text-[#b79cf0]" /> 총 지출 합계
                  </span>
                </div>
                {renderCurrencyLines(folderAllSpendingByCurrency, 'text-[#6741ac] dark:text-[#c9b3f9]')}
              </div>
            </div>
            <p className="w-full text-[9.5px] sm:text-[10px] text-gray-500 dark:text-gray-400 font-medium leading-tight text-right whitespace-nowrap truncate">
              ≈ ${folderAllSpendingTotalUSD.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({convertUSDToKRW(folderAllSpendingTotalUSD).toLocaleString()}원)
            </p>
          </div>

          <p className="text-[11px] font-bold text-gray-700 dark:text-gray-300 px-1 text-left">
            쇼핑 및 비쇼핑(식비·교통비·숙박비·액티비티·기타) 전체 지출내역이 합산됩니다.
          </p>

          {/* 6가지 소비유형 고정 순서 노출 (1.쇼핑 2.식비 3.교통비 4.숙박비 5.액티비티 6.기타 - '기타' 수기 입력 시 해당 분류명 표시) */}
          <div className="space-y-2">
            {(() => {
              const etcCustomKeys = Object.keys(etcCustomSummaryMap).sort((a, b) => {
                if (a === '기타') return 1;
                if (b === '기타') return -1;
                return 0;
              });

              const displayConsumptionRows: {
                rowKey: string;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
                group: ConsumptionGroupData;
              }[] = [];

              CONSUMPTION_CATEGORIES.forEach(({ key, label, icon }) => {
                if (key !== 'etc') {
                  displayConsumptionRows.push({
                    rowKey: key,
                    label,
                    icon,
                    group: consumptionSummaryMap[key],
                  });
                } else if (etcCustomKeys.length === 0) {
                  displayConsumptionRows.push({
                    rowKey: 'etc',
                    label: '기타',
                    icon,
                    group: consumptionSummaryMap.etc,
                  });
                } else {
                  etcCustomKeys.forEach((customLabel) => {
                    displayConsumptionRows.push({
                      rowKey: `etc__${customLabel}`,
                      label: customLabel,
                      icon,
                      group: etcCustomSummaryMap[customLabel],
                    });
                  });
                }
              });

              return displayConsumptionRows.map(({ rowKey: key, label, icon: CategoryIcon, group }) => {
              const isExpanded = !!expandedConsumptionTypes[key];
              const sortOrder = consumptionDateSort[key] || 'asc'; // 기본 날짜 오름차순(과거->최신)
              const dateKeys = Object.keys(group.dates).sort((a, b) =>
                sortOrder === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
              );
              const currEntries = Object.entries(group.byCurrency).filter(([, amt]) => amt > 0);

              return (
                <div
                  key={key}
                  className={`bg-white dark:bg-gray-800 rounded-3xl border transition-all overflow-hidden ${
                    isExpanded
                      ? 'border-[#9e82d9]/80 dark:border-[#795bb8]/70 shadow-sm ring-1 ring-[#724bb7]/15'
                      : 'border-gray-100 dark:border-gray-700 shadow-xs'
                  }`}
                >
                  {/* 소비유형 헤더 (클릭 시 1단계 날짜별 합산 드롭다운 토글) */}
                  <div
                    onClick={() =>
                      setExpandedConsumptionTypes((prev) => ({
                        ...prev,
                        [key]: !prev[key],
                      }))
                    }
                    className="p-3 sm:p-3.5 flex items-center justify-between cursor-pointer hover:bg-[#f6f3fd] dark:hover:bg-[#2a2042]/50 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#ebe4fa] dark:bg-[#382a59] text-[#6741ac] dark:text-[#c9b3f9] flex items-center justify-center shrink-0">
                        <CategoryIcon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 text-left">
                        <div className="flex items-center gap-1.5">
                          <h4 className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                            {label}
                          </h4>
                          <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-[#f1ecfc] dark:bg-[#332652] text-[#724bb7] dark:text-[#bfa6f5] leading-none shrink-0 whitespace-nowrap">
                            {group.receiptIds.size.toLocaleString()}건
                          </span>
                          {group.receiptIds.size > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConsumptionDateSort((prev) => ({
                                  ...prev,
                                  [key]: sortOrder === 'asc' ? 'desc' : 'asc',
                                }));
                                if (!isExpanded) {
                                  setExpandedConsumptionTypes((prev) => ({
                                    ...prev,
                                    [key]: true,
                                  }));
                                }
                              }}
                                title={sortOrder === 'asc' ? '날짜 오름차순(과거→최신)' : '날짜 내림차순(최신→과거)'}
                                className="w-5 h-5 rounded-md bg-[#f1ecfc] hover:bg-[#e4dbfa] dark:bg-[#332652] dark:hover:bg-[#423268] text-[#724bb7] dark:text-[#bfa6f5] border border-[#d6c8f5] dark:border-[#4b3878] flex items-center justify-center shrink-0 active:scale-95 transition-all"
                              >
                                <ArrowUpDown className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                          {group.receiptIds.size === 0 && (
                            <p className="text-[10.5px] text-gray-400 mt-0.5">
                              등록된 지출 내역 없음
                            </p>
                          )}
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        {currEntries.length === 0 ? (
                          <span className="text-sm font-black text-gray-400 dark:text-gray-500">0</span>
                        ) : (
                          <div className="text-sm font-black text-[#6741ac] dark:text-[#c9b3f9] flex flex-col items-end leading-tight">
                            {currEntries.map(([curr, amt]) => (
                              <span key={curr} className="whitespace-nowrap">
                                {curr} {formatLocalCurrencyPrice(amt, curr)}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="text-[10px] text-gray-400 mt-0.5 whitespace-nowrap">
                          ≈ ${group.totalUSD.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({convertUSDToKRW(group.totalUSD).toLocaleString()}원)
                        </p>
                      </div>
                      <div className="text-gray-400">
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </div>
                  </div>

                  {/* 1단계 드릴다운: 날짜별 합산액 리스트 (날짜 클릭 시 2단계 상점명/결제액 하위 목록 펼침) */}
                  {isExpanded && (
                    <div className="px-2.5 pb-2.5 pt-2 bg-[#f7f4fe]/80 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700/60 space-y-1.5">
                      {dateKeys.length === 0 ? (
                        <p className="text-center text-xs text-gray-400 py-3">
                          해당 소비유형에 등록된 지출 내역이 없습니다.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {dateKeys.map((dateStr) => {
                            const dInfo = group.dates[dateStr];
                            const dCurrEntries = Object.entries(dInfo.byCurrency);
                            const dateExpandKey = `${key}__${dateStr}`;
                            const isDateExpanded = !!expandedConsumptionDates[dateExpandKey];

                            // 해당 날짜의 상점(영수증) 목록을 영수증 시간 기준(createdAt)으로 선택된 정렬 방식대로 나열
                            const storeBuckets = Object.values(dInfo.receiptsMap).sort((a, b) =>
                              sortOrder === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt
                            );

                            return (
                              <div
                                key={dateStr}
                                className="rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700/70 overflow-hidden shadow-2xs"
                              >
                                <div
                                  onClick={() =>
                                    setExpandedConsumptionDates((prev) => ({
                                      ...prev,
                                      [dateExpandKey]: !prev[dateExpandKey],
                                    }))
                                  }
                                  className="p-2.5 hover:bg-[#f3effd] dark:hover:bg-[#2a2042]/60 cursor-pointer transition-all flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Calendar className="w-4 h-4 text-[#724bb7] dark:text-[#b79cf0] shrink-0" />
                                    <span className="text-[13.5px] sm:text-sm font-extrabold text-gray-900 dark:text-white whitespace-nowrap tabular-nums">
                                      {dateStr}
                                    </span>
                                    <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-[#f1ecfc] dark:bg-[#332652] text-[#724bb7] dark:text-[#bfa6f5] leading-none shrink-0 whitespace-nowrap">
                                      {dInfo.receiptIds.size.toLocaleString()}건
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <div className="text-right">
                                      <div className="text-sm sm:text-[15px] font-black text-gray-900 dark:text-white flex flex-col items-end leading-tight tabular-nums">
                                        {dCurrEntries.map(([curr, amt]) => (
                                          <span key={curr} className="whitespace-nowrap">
                                            {curr} {formatLocalCurrencyPrice(amt, curr)}
                                          </span>
                                        ))}
                                      </div>
                                      <p className="text-[11px] text-gray-400 font-medium mt-0.5 leading-tight whitespace-nowrap tabular-nums">
                                        ≈ {convertUSDToKRW(dInfo.totalUSD).toLocaleString()}원
                                      </p>
                                    </div>
                                    <div className="text-gray-400">
                                      {isDateExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                    </div>
                                  </div>
                                </div>

                                {/* 2단계 드릴다운: 상점명 / 총 물품 수량 / 결제액 하위 메뉴 */}
                                {isDateExpanded && (
                                  <div className="px-2 pb-2 pt-1.5 bg-[#f7f4fe]/50 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-700/50 space-y-1.5">
                                    {storeBuckets.map((bucket) => {
                                      const bCurrEntries = Object.entries(bucket.byCurrency);
                                      const etcCustomLabels =
                                        key === 'etc'
                                          ? Array.from(new Set(bucket.items.map((it) => getItemCategoryDisplayLabel(it))))
                                          : [];
                                      const popupSubTitle =
                                        key === 'etc' && etcCustomLabels.length > 0 ? etcCustomLabels.join(', ') : label;
                                      return (
                                        <div
                                          key={bucket.receiptId}
                                          onClick={() =>
                                            setSelectedReceiptItemsPopup({
                                              theme: 'purple',
                                              receiptId: bucket.receiptId,
                                              date: bucket.date,
                                              storeName: bucket.storeName,
                                              subTitle: popupSubTitle,
                                              items: bucket.items,
                                              allowReceiptEdit: false,
                                            })
                                          }
                                          className="px-2.5 py-2 rounded-xl bg-white dark:bg-gray-800 hover:bg-[#f3effd] dark:hover:bg-[#2a2042]/60 border border-gray-100 dark:border-gray-700/60 hover:border-[#b79cf0] dark:hover:border-[#5e4694] cursor-pointer transition-all flex items-center justify-between gap-2"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {bucket.isAiExtracted ? (
                                              <div
                                                onClick={(e) => {
                                                  if (bucket.receipt?.imageUrl) {
                                                    e.stopPropagation();
                                                    setSelectedReceipt(bucket.receipt);
                                                  }
                                                }}
                                                title={bucket.receipt?.imageUrl ? 'AI 추출 영수증 (클릭 시 원본 이미지)' : 'AI 추출 영수증'}
                                                className="w-7 h-7 rounded-lg bg-[#f1ecfc] dark:bg-[#332652] text-[#724bb7] dark:text-[#bfa6f5] border border-[#d6c8f5] dark:border-[#4b3878] flex items-center justify-center shrink-0 font-black text-[10px]"
                                              >
                                                AI
                                              </div>
                                            ) : (
                                              <div className="w-7 h-7 rounded-lg bg-[#f1ecfc] dark:bg-[#332652] text-[#724bb7] dark:text-[#bfa6f5] flex items-center justify-center shrink-0">
                                                <ReceiptIcon className="w-3.5 h-3.5" />
                                              </div>
                                            )}
                                            <div className="min-w-0 text-left flex items-center gap-1.5 flex-wrap">
                                              <span className="text-[13.5px] sm:text-sm font-extrabold text-gray-900 dark:text-white truncate">
                                                {bucket.storeName}
                                              </span>
                                              <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-[#f1ecfc] dark:bg-[#332652] text-[#724bb7] dark:text-[#bfa6f5] leading-none whitespace-nowrap shrink-0">
                                                {bucket.totalQuantity.toLocaleString()}개
                                              </span>
                                            </div>
                                          </div>

                                          <div className="text-right shrink-0 whitespace-nowrap">
                                            <div className="text-[13.5px] sm:text-sm font-black text-[#6741ac] dark:text-[#c9b3f9] flex flex-col items-end leading-tight tabular-nums">
                                              {bCurrEntries.map(([curr, amt]) => (
                                                <span key={curr}>
                                                  {curr} {formatLocalCurrencyPrice(amt, curr)}
                                                </span>
                                              ))}
                                            </div>
                                            <p className="text-[11px] text-gray-400 font-medium mt-0.5 leading-tight whitespace-nowrap tabular-nums">
                                              ≈ {convertUSDToKRW(bucket.totalUSD).toLocaleString()}원
                                            </p>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            });
            })()}
          </div>
        </div>
      )}

      {/* Content for Tab 3: 면세품목별 (기존 '날짜별 합산목록' 전면 개편 - 품목분류별 합산 → 클릭 시 일자별 내역) */}
      {activeTab === 'byDate' && (
        <div className="space-y-2.5">
          {/* 상단 여행폴더 선택 박스: 3개 탭 모두 동일한 높이(min-h-[96px]) 및 국가명·도시명 3글자+ 온전 표시 */}
          <div className="relative z-30 min-h-[96px] py-2.5 px-2 rounded-2xl bg-gradient-to-r from-blue-50/80 to-indigo-50/80 dark:from-blue-950/40 dark:to-indigo-950/40 border border-blue-100 dark:border-blue-900/50 shadow-xs flex flex-col justify-between gap-1.5">
            <div className="w-full flex items-start justify-between gap-1.5">
              <div className="relative z-40 flex items-center min-w-0 max-w-[58%] mt-1.5">
                <FolderSelect className="max-w-full" theme="blue" fitLongLabel={true} />
              </div>

              <div className="text-right flex flex-col items-end min-w-0 flex-1 pl-0.5 overflow-hidden">
                <div className="flex items-center justify-end gap-1 flex-wrap">
                  <span className="text-[11px] sm:text-xs font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1 shrink-0">
                    <Coins className="w-3.5 h-3.5" /> 구매내역 합계
                  </span>
                </div>
                {renderCurrencyLines(folderDutyIncludedByCurrency, 'text-blue-600 dark:text-blue-400')}
              </div>
            </div>
            <p className="w-full text-[9.5px] sm:text-[10px] text-gray-500 dark:text-gray-400 font-medium leading-tight text-right whitespace-nowrap truncate">
              ≈ ${folderDutyIncludedTotalUSD.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({convertUSDToKRW(folderDutyIncludedTotalUSD).toLocaleString()}원)
            </p>
          </div>

          {/* 하단 안내 문구 */}
          <p className="text-[11px] font-bold text-gray-700 dark:text-gray-300 px-1 text-left">
            물품 구매 금액만 합산됩니다.
          </p>

          {/* 품목분류별 합산 카드 리스트 (실제 결제 내역이 존재하는 쇼핑 품목분류만 노출) */}
          {activeDutyCategoryKeys.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-gray-800 rounded-3xl border border-gray-100 dark:border-gray-700">
              <p className="text-sm font-bold text-gray-600 dark:text-gray-300">
                선택된 폴더({selectedFolder})에 합산할 물품 구매 데이터가 없습니다.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeDutyCategoryKeys.map((catKey) => {
                const catGroup = dutyCategorySummaryMap[catKey];
                const isExpanded = !!expandedDutyCategories[catKey];
                const sortOrder = dutyCategoryDateSort[catKey] || 'asc'; // 기본 날짜 오름차순(과거->최신)
                const dateKeys = Object.keys(catGroup.dates).sort((a, b) =>
                  sortOrder === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
                );
                const currEntries = Object.entries(catGroup.byCurrency).filter(([, amt]) => amt > 0);

                return (
                  <div
                    key={catKey}
                    className={`bg-white dark:bg-gray-800 rounded-3xl border transition-all overflow-hidden ${
                      isExpanded
                        ? 'border-blue-400/70 dark:border-blue-500/60 shadow-sm ring-1 ring-blue-500/15'
                        : 'border-gray-100 dark:border-gray-700 shadow-xs'
                    }`}
                  >
                    {/* 품목분류 카드 헤더: 좌우 여백 축소 및 우측 금액을 최대한 우측 끝으로 배치하여 '일반(화장품,가방 포함)' 우측에 건수·정렬버튼이 한 줄로 표시되도록 확보 */}
                    <div
                      onClick={() =>
                        setExpandedDutyCategories((prev) => ({
                          ...prev,
                          [catKey]: !prev[catKey],
                        }))
                      }
                      className="px-2.5 py-3 flex items-center justify-between cursor-pointer hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors gap-1"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />
                        <div className="min-w-0 text-left flex-1">
                          <div className="flex items-center gap-1 flex-nowrap">
                            <h4 className="text-[13px] sm:text-sm font-extrabold text-gray-900 dark:text-white tracking-tight whitespace-nowrap truncate">
                              {catGroup.label}
                            </h4>
                            <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 leading-none shrink-0 whitespace-nowrap">
                              {catGroup.receiptIds.size.toLocaleString()}건
                            </span>
                            {catGroup.receiptIds.size > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDutyCategoryDateSort((prev) => ({
                                    ...prev,
                                    [catKey]: sortOrder === 'asc' ? 'desc' : 'asc',
                                  }));
                                  if (!isExpanded) {
                                    setExpandedDutyCategories((prev) => ({
                                      ...prev,
                                      [catKey]: true,
                                    }));
                                  }
                                }}
                                title={sortOrder === 'asc' ? '날짜 오름차순(과거→최신)' : '날짜 내림차순(최신→과거)'}
                                className="w-5 h-5 rounded-md bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/70 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/70 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                              >
                                <ArrowUpDown className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 pl-1">
                        <div className="text-right">
                          <div className="text-sm sm:text-base font-black text-blue-600 dark:text-blue-400 flex flex-col items-end leading-tight">
                            {currEntries.map(([curr, amt]) => (
                              <span key={curr} className="whitespace-nowrap">
                                {curr} {formatLocalCurrencyPrice(amt, curr)}
                              </span>
                            ))}
                          </div>
                          <p className="text-[10px] text-gray-400 mt-0.5 whitespace-nowrap">
                            ≈ ${catGroup.totalUSD.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({convertUSDToKRW(catGroup.totalUSD).toLocaleString()}원)
                          </p>
                        </div>
                        <div className="text-gray-400 -mr-0.5">
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </div>
                      </div>
                    </div>

                    {/* 1단계 드릴다운: 날짜별 합산액 리스트 (특정 날짜 클릭 시 2단계 상점명/결제액 하위 메뉴 펼침) */}
                    {isExpanded && (
                      <div className="px-2.5 pb-2.5 pt-2 bg-blue-50/30 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700/60 space-y-1.5">
                        {dateKeys.map((dateStr) => {
                          const dInfo = catGroup.dates[dateStr];
                          const dCurrEntries = Object.entries(dInfo.byCurrency);
                          const dateExpandKey = `${catKey}__${dateStr}`;
                          const isDateExpanded = !!expandedDutyCategoryDates[dateExpandKey];

                          // 해당 날짜의 상점(영수증) 목록을 영수증 시간 기준(createdAt)으로 선택된 정렬 방식대로 나열
                          const storeBuckets = Object.values(dInfo.receiptsMap).sort((a, b) =>
                            sortOrder === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt
                          );

                          return (
                            <div
                              key={dateStr}
                              className="rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700/70 overflow-hidden shadow-2xs"
                            >
                              <div
                                onClick={() =>
                                  setExpandedDutyCategoryDates((prev) => ({
                                    ...prev,
                                    [dateExpandKey]: !prev[dateExpandKey],
                                  }))
                                }
                                className="px-2.5 py-2 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 cursor-pointer transition-all flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                  <span className="text-[13.5px] sm:text-sm font-extrabold text-gray-900 dark:text-white whitespace-nowrap tabular-nums">
                                    {dateStr}
                                  </span>
                                  <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 leading-none shrink-0 whitespace-nowrap">
                                    {dInfo.receiptIds.size.toLocaleString()}건
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <div className="text-right">
                                    <div className="font-black text-gray-900 dark:text-white flex flex-col items-end leading-tight tabular-nums">
                                      {dCurrEntries.map(([curr, amt]) => {
                                        const lineText = `${curr} ${formatLocalCurrencyPrice(amt, curr)}`;
                                        return (
                                          <span key={curr} className={`whitespace-nowrap ${getFluidTextSizeClass(lineText, 'amount')}`}>
                                            {lineText}
                                          </span>
                                        );
                                      })}
                                    </div>
                                    {(() => {
                                      const usdKrwText = `≈ $${dInfo.totalUSD.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${convertUSDToKRW(dInfo.totalUSD).toLocaleString()}원)`;
                                      return (
                                        <p className={`${getFluidTextSizeClass(usdKrwText, 'sub')} text-gray-400 font-medium leading-tight whitespace-nowrap tabular-nums`}>
                                          {usdKrwText}
                                        </p>
                                      );
                                    })()}
                                  </div>
                                  <div className="text-gray-400">
                                    {isDateExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                  </div>
                                </div>
                              </div>

                              {/* 2단계 드릴다운: 상점명 / 총 물품 수량 / 결제액 하위 메뉴 */}
                              {isDateExpanded && (
                                <div className="px-2 pb-2 pt-1.5 bg-blue-50/20 dark:bg-gray-900/40 border-t border-gray-100 dark:border-gray-700/50 space-y-1.5">
                                  {storeBuckets.map((bucket) => {
                                    const bCurrEntries = Object.entries(bucket.byCurrency);
                                    return (
                                      <div
                                        key={bucket.receiptId}
                                        onClick={() =>
                                          setSelectedReceiptItemsPopup({
                                            theme: 'blue',
                                            receiptId: bucket.receiptId,
                                            date: bucket.date,
                                            storeName: bucket.storeName,
                                            subTitle: catGroup.label,
                                            items: bucket.items,
                                            allowReceiptEdit: false,
                                          })
                                        }
                                        className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-gray-800 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 border border-gray-100 dark:border-gray-700/60 hover:border-blue-300 dark:hover:border-blue-700 cursor-pointer transition-all flex items-center justify-between gap-2"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          {bucket.isAiExtracted ? (
                                            <div
                                              onClick={(e) => {
                                                if (bucket.receipt?.imageUrl) {
                                                  e.stopPropagation();
                                                  setSelectedReceipt(bucket.receipt);
                                                }
                                              }}
                                              title={bucket.receipt?.imageUrl ? 'AI 추출 영수증 (클릭 시 원본 이미지)' : 'AI 추출 영수증'}
                                              className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 border border-blue-200/70 dark:border-blue-800/60 flex items-center justify-center shrink-0 font-black text-[10px]"
                                            >
                                              AI
                                            </div>
                                          ) : (
                                            <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                              <ReceiptIcon className="w-3.5 h-3.5" />
                                            </div>
                                          )}
                                          <div className="min-w-0 text-left flex items-center gap-1.5 flex-wrap">
                                            <span className="text-[13.5px] sm:text-sm font-extrabold text-gray-900 dark:text-white truncate">
                                              {bucket.storeName}
                                            </span>
                                            <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 leading-none whitespace-nowrap shrink-0">
                                              {bucket.totalQuantity.toLocaleString()}개
                                            </span>
                                          </div>
                                        </div>

                                        <div className="text-right shrink-0 whitespace-nowrap">
                                          <div className="font-black text-blue-600 dark:text-blue-400 flex flex-col items-end leading-tight tabular-nums">
                                            {bCurrEntries.map(([curr, amt]) => {
                                              const lineText = `${curr} ${formatLocalCurrencyPrice(amt, curr)}`;
                                              return (
                                                <span key={curr} className={getFluidTextSizeClass(lineText, 'amount')}>
                                                  {lineText}
                                                </span>
                                              );
                                            })}
                                          </div>
                                          {(() => {
                                            const usdKrwText = `≈ $${bucket.totalUSD.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${convertUSDToKRW(bucket.totalUSD).toLocaleString()}원)`;
                                            return (
                                              <p className={`${getFluidTextSizeClass(usdKrwText, 'sub')} text-gray-400 font-medium leading-tight whitespace-nowrap tabular-nums`}>
                                                {usdKrwText}
                                              </p>
                                            );
                                          })()}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: 3개 탭 공통 - 상점명/결제액 하위 목록 클릭 시 품목명 / 수량 / 금액 팝업 */}
      {selectedReceiptItemsPopup && (() => {
        const liveReceipt = receipts.find((r) => r.id === selectedReceiptItemsPopup.receiptId);
        const displayItems = selectedReceiptItemsPopup.allowReceiptEdit && liveReceipt
          ? liveReceipt.items
          : selectedReceiptItemsPopup.items.map((it) => {
              if (!liveReceipt) return it;
              return liveReceipt.items.find((liveIt) => liveIt.id === it.id) || it;
            });
        const popupTheme = selectedReceiptItemsPopup.theme;
        const themeAccentText =
          popupTheme === 'emerald'
            ? 'text-emerald-600 dark:text-emerald-400'
            : popupTheme === 'purple'
            ? 'text-[#6741ac] dark:text-[#c9b3f9]'
            : 'text-blue-600 dark:text-blue-400';
        const themeBadgeStyle =
          popupTheme === 'emerald'
            ? 'bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
            : popupTheme === 'purple'
            ? 'bg-[#f1ecfc] dark:bg-[#332652] text-[#724bb7] dark:text-[#bfa6f5]'
            : 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400';
        const themeButtonBg =
          popupTheme === 'emerald'
            ? 'bg-emerald-600 hover:bg-emerald-700'
            : popupTheme === 'purple'
            ? 'bg-[#724bb7] hover:bg-[#613da3]'
            : 'bg-blue-600 hover:bg-blue-700';

        const totalPopupQty = displayItems.reduce((sum, it) => sum + (it.quantity || 1), 0);

        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 overscroll-contain"
            onClick={() => setSelectedReceiptItemsPopup(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-md max-h-[88vh] overflow-hidden shadow-2xl border border-gray-100 dark:border-gray-700 flex flex-col animate-in fade-in zoom-in-95"
            >
              <div
                className="w-full max-h-[88vh] overflow-y-auto overscroll-contain px-3 py-3.5 modal-scroll touch-pan-y"
                style={{ WebkitOverflowScrolling: 'touch' }}
              >
                {/* 상단 헤더 */}
                <div className="flex justify-between items-start gap-2 mb-2.5 pb-2 border-b border-gray-100 dark:border-gray-700">
                  <div className="text-left min-w-0">
                    <span className={`text-xs font-extrabold ${themeAccentText} block`}>
                      {selectedReceiptItemsPopup.date}
                      {selectedReceiptItemsPopup.subTitle ? ` · ${selectedReceiptItemsPopup.subTitle}` : ''}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                      <h3 className="font-black text-base text-gray-900 dark:text-white break-keep">
                        {cleanStoreName(selectedReceiptItemsPopup.storeName)}
                      </h3>
                      <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-md leading-none whitespace-nowrap shrink-0 ${themeBadgeStyle}`}>
                        {totalPopupQty.toLocaleString()}개
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {selectedReceiptItemsPopup.allowReceiptEdit && liveReceipt?.imageUrl && (
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(liveReceipt)}
                        className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 px-2 py-1 rounded-xl border border-emerald-200/70 dark:border-emerald-800/60 flex items-center gap-1"
                      >
                        <ImageIcon className="w-3 h-3" /> 원본
                      </button>
                    )}
                    {selectedReceiptItemsPopup.allowReceiptEdit && liveReceipt && (
                      <button
                        type="button"
                        onClick={() => setReceiptIdToDelete(liveReceipt.id)}
                        className="p-1.5 rounded-full text-gray-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                        title="영수증 삭제"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedReceiptItemsPopup(null)}
                      className="p-1 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* 컬럼 헤더: 품목명(하단 수량) / 금액 */}
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] font-bold text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700/60">
                  <span className="flex-1 text-left">품목명 / 수량</span>
                  <span className="shrink-0 text-right">금액</span>
                </div>

                {/* 품목 리스트 */}
                <div className="space-y-1.5 my-2">
                  {displayItems.length === 0 ? (
                    <p className="text-center text-xs text-gray-400 py-5">등록된 품목이 없습니다.</p>
                  ) : (
                    displayItems.map((item, idx) => {
                      const isTaxExcluded = isNonShoppingCategory(item.category);
                      const formattedPrice = formatLocalCurrencyPrice(item.priceLocal ?? 0, item.currency || 'USD');
                      const fullPriceText = `${item.currency || 'USD'} ${formattedPrice}`;
                      const qtyNumberText = (item.quantity || 1).toLocaleString();
                      const qtyUnitText =
                        item.category === 'tobacco'
                          ? `${qtyNumberText}보루`
                          : item.category === 'perfume'
                          ? `${qtyNumberText}병(${(item.perfumeMl || 50).toLocaleString()}ml)`
                          : item.category === 'liquor'
                          ? `${qtyNumberText}병(${(item.liquorMl || 750).toLocaleString()}ml)`
                          : `${qtyNumberText}개`;

                      return (
                        <div
                          key={item.id || idx}
                          className={`p-2.5 rounded-2xl border transition-all ${
                            item.excludedFromDuty || isTaxExcluded
                              ? 'bg-gray-50/70 dark:bg-gray-900/40 border-gray-200/70 dark:border-gray-800'
                              : 'bg-gray-50 dark:bg-gray-900/70 border-gray-100 dark:border-gray-700/70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            {/* 좌측: 품목명 및 품목명 바로 아래 수량 표시 */}
                            <div className="flex-1 min-w-0 text-left">
                              <div className="flex items-start gap-1.5">
                                {selectedReceiptItemsPopup.allowReceiptEdit && !isTaxExcluded && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExcludeItem(selectedReceiptItemsPopup.receiptId, item.id)}
                                    className="mt-0.5 text-emerald-600 dark:text-emerald-400 hover:scale-110 transition-transform shrink-0"
                                    title={item.excludedFromDuty ? '면세 계산에 포함하기' : '면세 계산에서 제외하기'}
                                  >
                                    {item.excludedFromDuty ? (
                                      <Square className="w-4 h-4 text-gray-400" />
                                    ) : (
                                      <CheckSquare className="w-4 h-4" />
                                    )}
                                  </button>
                                )}

                                <div
                                  onClick={() => {
                                    if (!selectedReceiptItemsPopup.allowReceiptEdit) return;
                                    setEditingItemData({ receiptId: selectedReceiptItemsPopup.receiptId, item });
                                    setEditName(item.name);
                                    setEditCategory(item.category);
                                    setEditCustomCategoryText(item.customCategoryText || '');
                                    setEditPriceLocal(formatNumericInputWithCommas(String(item.priceLocal ?? 0)));
                                    setEditTaxLocal(formatNumericInputWithCommas(String(item.taxLocal ?? 0)));
                                    setEditCurrency(item.currency);
                                    setEditQuantity(item.quantity || 1);
                                    setEditPerfumeMl(item.category === 'liquor' ? (item.liquorMl || 750) : (item.perfumeMl || 50));
                                  }}
                                  className={`min-w-0 flex-1 ${
                                    selectedReceiptItemsPopup.allowReceiptEdit ? 'cursor-pointer group' : ''
                                  }`}
                                >
                                  {/* 1줄: 품목명 */}
                                  <div className="flex items-center gap-1 flex-wrap">
                                    <span
                                      className={`text-[13.5px] sm:text-[15px] font-extrabold break-keep leading-snug ${
                                        item.excludedFromDuty
                                          ? 'line-through text-gray-400 dark:text-gray-500'
                                          : 'text-gray-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                                      }`}
                                    >
                                      {item.name}
                                    </span>
                                    {selectedReceiptItemsPopup.allowReceiptEdit && (
                                      <Edit2 className="w-3.5 h-3.5 text-gray-400 group-hover:text-emerald-600 shrink-0" />
                                    )}
                                  </div>

                                  {/* 2줄(품목명 아래): 수량 및 분류 뱃지 */}
                                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                    <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-md leading-none whitespace-nowrap shrink-0 ${themeBadgeStyle}`}>
                                      {qtyUnitText}
                                    </span>
                                    <span className="text-[10.5px] px-1.5 py-0.5 rounded-md bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-semibold border border-gray-200/70 dark:border-gray-700 leading-none whitespace-nowrap">
                                      {getItemCategoryDisplayLabel(item)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* 우측: 금액 (천만 단위 10,000,000 이상도 절대 잘리지 않도록 충분한 영역 및 반응형 폰트 확보) */}
                            <div className="shrink-0 text-right flex items-start gap-1.5 pl-1">
                              <div className="whitespace-nowrap tabular-nums">
                                <div
                                  className={`font-black text-gray-900 dark:text-white leading-tight ${
                                    fullPriceText.length >= 15
                                      ? 'text-xs sm:text-[13px] tracking-tight'
                                      : 'text-[13.5px] sm:text-[15px]'
                                  }`}
                                >
                                  {fullPriceText}
                                </div>
                                {(() => {
                                  const convText =
                                    popupTheme === 'emerald' || popupTheme === 'purple'
                                      ? `≈ ${convertUSDToKRW(item.priceUSD || 0).toLocaleString()}원`
                                      : `≈ $${(item.priceUSD || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${convertUSDToKRW(item.priceUSD || 0).toLocaleString()}원)`;
                                  return (
                                    <div className={`${getFluidTextSizeClass(convText, 'sub')} text-gray-400 font-medium mt-0.5 leading-tight whitespace-nowrap tabular-nums`}>
                                      {convText}
                                    </div>
                                  );
                                })()}
                                {popupTheme !== 'blue' && (item.taxLocal ?? 0) > 0 && (() => {
                                  const taxText = `세금 ${item.currency} ${formatLocalCurrencyPrice(item.taxLocal || 0, item.currency || 'USD')}`;
                                  return (
                                    <div className={`${getFluidTextSizeClass(taxText, 'sub')} text-gray-400 font-medium leading-tight whitespace-nowrap tabular-nums`}>
                                      {taxText}
                                    </div>
                                  );
                                })()}
                              </div>

                              {selectedReceiptItemsPopup.allowReceiptEdit && (
                                <button
                                  type="button"
                                  onClick={() => deleteItemFromReceipt(selectedReceiptItemsPopup.receiptId, item.id)}
                                  className="text-gray-300 hover:text-rose-500 p-1 transition-colors shrink-0"
                                  title="품목 삭제"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* 하단 액션 버튼 영역 */}
                {selectedReceiptItemsPopup.allowReceiptEdit && liveReceipt && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetReceiptForAdd(liveReceipt.id);
                      setNewItemCurrency(liveReceipt.items[0]?.currency || 'USD');
                    }}
                    className="w-full py-2 mb-2 rounded-2xl border border-dashed border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 text-xs font-extrabold flex items-center justify-center gap-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> 품목 직접 추가
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedReceiptItemsPopup(null)}
                  className={`w-full py-2.5 rounded-2xl ${themeButtonBg} text-white font-bold text-xs shadow-xs transition-colors`}
                >
                  확인
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal: View Receipt Image */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-sm max-h-[90vh] overflow-hidden shadow-2xl border border-gray-100 dark:border-gray-700 flex flex-col">
            <div
              className="w-full max-h-[90vh] overflow-y-auto overscroll-contain p-5 modal-scroll touch-pan-y"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-extrabold text-sm text-gray-900 dark:text-white">
                영수증 상세 정보
              </h3>
              <button 
                onClick={() => setSelectedReceipt(null)}
                className="p-1 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedReceipt.imageUrl ? (
              <div className="rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700 mb-3 bg-black">
                <img 
                  src={selectedReceipt.imageUrl} 
                  alt="Original receipt" 
                  className="w-full max-h-72 object-contain mx-auto"
                />
              </div>
            ) : (
              <div className="p-6 bg-gray-100 dark:bg-gray-900 rounded-2xl text-center text-xs text-gray-400 mb-3">
                원본 이미지 없음 (직접 등록된 내역)
              </div>
            )}

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-500">저장 폴더</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">📁 {selectedReceipt.folderName}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-500">상점명</span>
                <span className="font-bold text-gray-900 dark:text-white">{cleanStoreName(selectedReceipt.storeName)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-500">일자</span>
                <span className="font-bold text-gray-900 dark:text-white">{selectedReceipt.date}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-700">
                <span className="text-gray-500">총 결제액</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  {selectedReceipt.items[0]?.currency || 'USD'} {selectedReceipt.items.reduce((sum, it) => sum + (it.priceLocal || 0), 0).toLocaleString()}
                </span>
              </div>
            </div>

            <button
              onClick={() => setSelectedReceipt(null)}
              className="mt-4 w-full py-2.5 rounded-2xl bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-white font-bold text-xs"
            >
              닫기
            </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Direct item add */}
      {targetReceiptForAdd && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-sm max-h-[90vh] overflow-hidden shadow-2xl border border-gray-100 dark:border-gray-700 animate-in fade-in zoom-in-95 relative flex flex-col">
            <div
              className="w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 modal-scroll touch-pan-y"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
            {/* 상단 슬라이드다운 커스텀 Toast 알림 컴포넌트 */}
            {toastMessage && (
              <div className="absolute top-3 left-4 right-4 z-50 animate-in slide-in-from-top-3 fade-in duration-200">
                <div className={`flex items-center gap-2 p-3 rounded-2xl shadow-xl border text-xs font-bold ${
                  toastType === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/90 dark:text-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/90 dark:text-rose-200 dark:border-rose-800'
                }`}>
                  {toastType === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span className="flex-1 text-left leading-tight">{toastMessage}</span>
                </div>
              </div>
            )}

            <div className="flex justify-between items-center mb-4">
              <h3 className="font-extrabold text-base text-gray-900 dark:text-white">
                품목 직접 추가
              </h3>
              <button 
                onClick={() => setTargetReceiptForAdd(null)}
                className="p-1 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddItem} className="space-y-3 text-xs text-left">
              {/* 통일된 드롭다운 디자인: 품목 카테고리 (품목명 상단으로 배치) */}
              <div className="relative">
                <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                  품목 카테고리
                </label>
                <div className="flex gap-1.5 items-center">
                  <button
                    type="button"
                    onClick={() => setIsAddCatDropdownOpen(!isAddCatDropdownOpen)}
                    className="flex-1 px-3 py-2.5 rounded-2xl bg-white/75 hover:bg-white/90 dark:bg-gray-700/75 dark:hover:bg-gray-700/90 backdrop-blur-sm font-bold text-xs text-gray-800 dark:text-white flex items-center justify-between border border-gray-200/80 dark:border-gray-600/80 transition-colors min-w-0"
                  >
                    <span className="truncate">{CATEGORY_LABELS[newItemCategory]}</span>
                    <ChevronDown className={`w-3.5 h-3.5 text-gray-500 shrink-0 transition-transform duration-200 ${isAddCatDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {newItemCategory === 'etc' && (
                    <input
                      type="text"
                      maxLength={5}
                      value={newItemCustomCategoryText}
                      onChange={(e) => setNewItemCustomCategoryText(e.target.value.slice(0, 5))}
                      placeholder="직접입력(5자)"
                      className="w-[105px] shrink-0 px-2.5 py-2.5 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-blue-300 dark:border-blue-700 text-xs font-bold text-gray-800 dark:text-white placeholder:text-gray-400 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  )}
                </div>

                {isAddCatDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsAddCatDropdownOpen(false)}
                      onTouchMove={(e) => e.preventDefault()}
                      onWheel={(e) => e.preventDefault()}
                    />
                    <div className="absolute left-0 right-0 top-16 z-50 w-full max-h-[195px] overflow-y-auto overscroll-contain bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-150 scrollbar-thin">
                      {CATEGORY_ORDER.map((cat) => {
                        const isSelected = cat === newItemCategory;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setNewItemCategory(cat);
                              setIsAddCatDropdownOpen(false);
                              if (cat === 'perfume') {
                                setNewItemPerfumeMl(50);
                                setNewItemQuantity(1);
                              } else if (cat === 'liquor') {
                                setNewItemPerfumeMl(750);
                                setNewItemQuantity(1);
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                              isSelected
                                ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 font-bold'
                                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                            }`}
                          >
                            <span>{CATEGORY_LABELS[cat]}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0 ml-1" />}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* 품목명 + 수량(병/보루/개) + (주류/향수 전용) 용량(ml) 배치 */}
              <div className="flex gap-1.5 items-start">
                <div className="flex-1 min-w-0">
                  <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                    품목명 *
                  </label>
                  <input
                    type="text"
                    placeholder={newItemCategory === 'perfume' ? "예: 샤넬 넘버5" : newItemCategory === 'liquor' ? "예: 발렌타인" : "예: 구찌 지갑"}
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-medium"
                  />
                </div>

                {newItemCategory === 'perfume' || newItemCategory === 'liquor' ? (
                  <>
                    {/* 수량 (단위: 병) - 용량과 동일한 가로 너비 & 3자리(999) 넉넉한 크기 */}
                    <div className="w-[78px] shrink-0">
                      <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1 truncate">
                        수량 *
                      </label>
                      <div className="flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={newItemQuantity ? newItemQuantity.toLocaleString() : ''}
                          onChange={(e) => {
                            const parsed = parseInt(e.target.value.replace(/,/g, ''), 10);
                            setNewItemQuantity(Number.isNaN(parsed) ? 1 : Math.max(1, parsed));
                          }}
                          className="w-full text-center bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                        />
                        <span className="text-[11px] text-gray-500 dark:text-gray-400 font-bold ml-1 shrink-0">
                          병
                        </span>
                      </div>
                    </div>

                    {/* 용량 (단위: ml) - 수량과 동일한 가로 너비 & 3자리(999) 넉넉한 크기 */}
                    <div className="w-[78px] shrink-0">
                      <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1 truncate">
                        용량 *
                      </label>
                      <div className="flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={newItemPerfumeMl ? newItemPerfumeMl.toLocaleString() : ''}
                          onChange={(e) => {
                            const parsed = parseInt(e.target.value.replace(/,/g, ''), 10);
                            setNewItemPerfumeMl(Number.isNaN(parsed) ? 0 : Math.max(1, parsed));
                          }}
                          className="w-full text-center bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                        />
                        <span className="text-[11px] text-blue-600 dark:text-blue-400 font-bold ml-0.5 shrink-0">
                          ml
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="w-[40%] shrink-0">
                    <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1 truncate">
                      수량 *
                    </label>
                    <div className="flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-1.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => setNewItemQuantity(prev => Math.max(1, prev - 1))}
                        className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-500 active:scale-95"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={newItemQuantity ? newItemQuantity.toLocaleString() : ''}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value.replace(/,/g, ''), 10);
                          setNewItemQuantity(Number.isNaN(parsed) ? 1 : Math.max(1, parsed));
                        }}
                        className="w-full text-center bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => setNewItemQuantity(prev => prev + 1)}
                        className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-500 active:scale-95"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400 font-bold mr-0.5 shrink-0">
                        {newItemCategory === 'tobacco' ? '보루' : '개'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {/* 통일된 드롭다운 디자인: 결제 통화 */}
                <div className="relative">
                  <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                    결제 통화
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddCurrDropdownOpen(!isAddCurrDropdownOpen)}
                    className="w-full px-2.5 py-2.5 rounded-2xl bg-white/75 hover:bg-white/90 dark:bg-gray-700/75 dark:hover:bg-gray-700/90 backdrop-blur-sm font-bold text-xs text-gray-800 dark:text-white flex items-center justify-between border border-gray-200/80 dark:border-gray-600/80 transition-colors"
                  >
                    <span>{newItemCurrency}</span>
                    <ChevronDown className={`w-3.5 h-3.5 text-gray-500 transition-transform duration-200 ${isAddCurrDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isAddCurrDropdownOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsAddCurrDropdownOpen(false)}
                        onTouchMove={(e) => e.preventDefault()}
                        onWheel={(e) => e.preventDefault()}
                      />
                      <div className="absolute left-0 right-0 top-16 z-50 w-full max-h-[195px] overflow-y-auto overscroll-contain bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-150 scrollbar-thin">
                        {Array.from(new Set([...Object.keys(CURRENCY_INFO), newItemCurrency])).map((curr) => {
                          const isSelected = curr === newItemCurrency;
                          return (
                            <button
                              key={curr}
                              type="button"
                              onClick={() => {
                                setNewItemCurrency(curr);
                                setIsAddCurrDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                                isSelected
                                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 font-bold'
                                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                              }`}
                            >
                              <span>{curr}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0 ml-1" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                    결제 금액 *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(formatNumericInputWithCommas(e.target.value))}
                    required
                    className="w-full px-3 py-2.5 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                  현지 세금 { isNonShoppingCategory(newItemCategory) && <span className="text-rose-500 font-normal">(세금 입력 제외 대상)</span> }
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={isNonShoppingCategory(newItemCategory) ? "세금 제외 대상 (0원 처리)" : "0"}
                  value={isNonShoppingCategory(newItemCategory) ? '' : newItemTax}
                  onChange={(e) => setNewItemTax(formatNumericInputWithCommas(e.target.value))}
                  disabled={isNonShoppingCategory(newItemCategory)}
                  className={`w-full px-3 py-2 rounded-xl border ${
                    isNonShoppingCategory(newItemCategory)
                      ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 border-gray-200 dark:border-gray-700 cursor-not-allowed'
                      : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700'
                  }`}
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-3 rounded-2xl bg-blue-600 text-white font-bold text-xs shadow-md"
                >
                  영수증에 품목 추가
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Existing Item (품목명, 품목분류, 금액, 세금 수정 기능) */}
      {editingItemData && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-sm max-h-[90vh] overflow-hidden shadow-2xl border border-gray-100 dark:border-gray-700 animate-in fade-in zoom-in-95 relative flex flex-col">
            <div
              className="w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 modal-scroll touch-pan-y"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
            {/* 상단 슬라이드다운 커스텀 Toast 알림 컴포넌트 */}
            {toastMessage && (
              <div className="absolute top-3 left-4 right-4 z-50 animate-in slide-in-from-top-3 fade-in duration-200">
                <div className={`flex items-center gap-2 p-3 rounded-2xl shadow-xl border text-xs font-bold ${
                  toastType === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/90 dark:text-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/90 dark:text-rose-200 dark:border-rose-800'
                }`}>
                  {toastType === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span className="flex-1 text-left leading-tight">{toastMessage}</span>
                </div>
              </div>
            )}

            <div className="flex justify-between items-center mb-4">
              <h3 className="font-extrabold text-base text-gray-900 dark:text-white flex items-center gap-1.5">
                <Edit2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                품목 정보 수정
              </h3>
              <button 
                onClick={() => setEditingItemData(null)}
                className="p-1 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!editName.trim()) {
                  showToast('품목명을 입력해 주세요!');
                  return;
                }
                if (!editQuantity || editQuantity < 1) {
                  showToast('수량을 1 이상 입력해 주세요!');
                  return;
                }
                if (editCategory === 'perfume' || editCategory === 'liquor') {
                  if (!editPerfumeMl || editPerfumeMl <= 0) {
                    showToast('용량(ml)을 올바르게 입력해 주세요!');
                    return;
                  }
                }
                const price = parseNumericFromFormatted(editPriceLocal);
                if (!editPriceLocal || price <= 0) {
                  showToast('결제 금액을 올바르게 입력해 주세요!');
                  return;
                }

                const isTaxExcludedCategory = isNonShoppingCategory(editCategory);
                const priceUSD = convertCurrencyToUSD(price, editCurrency);

                const isPerfume = editCategory === 'perfume';
                const isLiquor = editCategory === 'liquor';
                const isTobacco = editCategory === 'tobacco';
                const q = Math.max(1, Math.floor(editQuantity || 1));
                const perfumeVal = isPerfume ? (editPerfumeMl || 50) : undefined;
                const liquorMlVal = isLiquor ? (editPerfumeMl || 750) : undefined;

                const updated: ProductItem = {
                  ...editingItemData.item,
                  name: editName.trim(),
                  category: editCategory,
                  customCategoryText: editCategory === 'etc' && editCustomCategoryText.trim() ? editCustomCategoryText.trim().slice(0, 5) : undefined,
                  priceLocal: price,
                  priceUSD: priceUSD,
                  currency: editCurrency,
                  quantity: q,
                  liquorBottles: isLiquor ? q : undefined,
                  liquorMl: liquorMlVal,
                  tobaccoPacks: isTobacco ? (q * 10) : undefined,
                  perfumeMl: perfumeVal,
                  taxLocal: isTaxExcludedCategory ? 0 : parseNumericFromFormatted(editTaxLocal),
                };

                updateItemInReceipt(editingItemData.receiptId, updated);
                setEditingItemData(null);
              }}
              className="space-y-3 text-xs text-left"
            >
              {/* 통일된 드롭다운 디자인: 품목 카테고리 (품목명 상단으로 배치) */}
              <div className="relative">
                <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                  품목 카테고리
                </label>
                <div className="flex gap-1.5 items-center">
                  <button
                    type="button"
                    onClick={() => setIsEditCatDropdownOpen(!isEditCatDropdownOpen)}
                    className="flex-1 px-3 py-2.5 rounded-2xl bg-white/75 hover:bg-white/90 dark:bg-gray-700/75 dark:hover:bg-gray-700/90 backdrop-blur-sm font-bold text-xs text-gray-800 dark:text-white flex items-center justify-between border border-gray-200/80 dark:border-gray-600/80 transition-colors min-w-0"
                  >
                    <span className="truncate">{CATEGORY_LABELS[editCategory]}</span>
                    <ChevronDown className={`w-3.5 h-3.5 text-gray-500 shrink-0 transition-transform duration-200 ${isEditCatDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {editCategory === 'etc' && (
                    <input
                      type="text"
                      maxLength={5}
                      value={editCustomCategoryText}
                      onChange={(e) => setEditCustomCategoryText(e.target.value.slice(0, 5))}
                      placeholder="직접입력(5자)"
                      className="w-[105px] shrink-0 px-2.5 py-2.5 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-blue-300 dark:border-blue-700 text-xs font-bold text-gray-800 dark:text-white placeholder:text-gray-400 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  )}
                </div>

                {isEditCatDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsEditCatDropdownOpen(false)}
                      onTouchMove={(e) => e.preventDefault()}
                      onWheel={(e) => e.preventDefault()}
                    />
                    <div className="absolute left-0 right-0 top-16 z-50 w-full max-h-[195px] overflow-y-auto overscroll-contain bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-150 scrollbar-thin">
                      {CATEGORY_ORDER.map((cat) => {
                        const isSelected = cat === editCategory;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setEditCategory(cat);
                              setIsEditCatDropdownOpen(false);
                              if (cat === 'perfume') {
                                setEditPerfumeMl(50);
                                setEditQuantity(1);
                              } else if (cat === 'liquor') {
                                setEditPerfumeMl(750);
                                setEditQuantity(1);
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                              isSelected
                                ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 font-bold'
                                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                            }`}
                          >
                            <span>{CATEGORY_LABELS[cat]}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0 ml-1" />}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* 품목명 + 수량(병/보루/개) + (주류/향수 전용) 용량(ml) 배치 */}
              <div className="flex gap-1.5 items-start">
                <div className="flex-1 min-w-0">
                  <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                    품목명 *
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-medium"
                  />
                </div>

                {editCategory === 'perfume' || editCategory === 'liquor' ? (
                  <>
                    {/* 수량 (단위: 병) - 용량과 동일한 가로 너비 & 3자리(999) 넉넉한 크기 */}
                    <div className="w-[78px] shrink-0">
                      <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1 truncate">
                        수량 *
                      </label>
                      <div className="flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={editQuantity ? editQuantity.toLocaleString() : ''}
                          onChange={(e) => {
                            const parsed = parseInt(e.target.value.replace(/,/g, ''), 10);
                            setEditQuantity(Number.isNaN(parsed) ? 1 : Math.max(1, parsed));
                          }}
                          className="w-full text-center bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                        />
                        <span className="text-[11px] text-gray-500 dark:text-gray-400 font-bold ml-1 shrink-0">
                          병
                        </span>
                      </div>
                    </div>

                    {/* 용량 (단위: ml) - 수량과 동일한 가로 너비 & 3자리(999) 넉넉한 크기 */}
                    <div className="w-[78px] shrink-0">
                      <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1 truncate">
                        용량 *
                      </label>
                      <div className="flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2 py-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={editPerfumeMl ? editPerfumeMl.toLocaleString() : ''}
                          onChange={(e) => {
                            const parsed = parseInt(e.target.value.replace(/,/g, ''), 10);
                            setEditPerfumeMl(Number.isNaN(parsed) ? 0 : Math.max(1, parsed));
                          }}
                          className="w-full text-center bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                        />
                        <span className="text-[11px] text-blue-600 dark:text-blue-400 font-bold ml-0.5 shrink-0">
                          ml
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="w-[40%] shrink-0">
                    <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1 truncate">
                      수량 *
                    </label>
                    <div className="flex items-center rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-1.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => setEditQuantity(prev => Math.max(1, prev - 1))}
                        className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-500 active:scale-95"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={editQuantity ? editQuantity.toLocaleString() : ''}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value.replace(/,/g, ''), 10);
                          setEditQuantity(Number.isNaN(parsed) ? 1 : Math.max(1, parsed));
                        }}
                        className="w-full text-center bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => setEditQuantity(prev => prev + 1)}
                        className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-500 active:scale-95"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400 font-bold mr-0.5 shrink-0">
                        {editCategory === 'tobacco' ? '보루' : '개'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {/* 통일된 드롭다운 디자인: 결제 통화 */}
                <div className="relative">
                  <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                    결제 통화
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsEditCurrDropdownOpen(!isEditCurrDropdownOpen)}
                    className="w-full px-2.5 py-2.5 rounded-2xl bg-white/75 hover:bg-white/90 dark:bg-gray-700/75 dark:hover:bg-gray-700/90 backdrop-blur-sm font-bold text-xs text-gray-800 dark:text-white flex items-center justify-between border border-gray-200/80 dark:border-gray-600/80 transition-colors"
                  >
                    <span>{editCurrency}</span>
                    <ChevronDown className={`w-3.5 h-3.5 text-gray-500 transition-transform duration-200 ${isEditCurrDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isEditCurrDropdownOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsEditCurrDropdownOpen(false)}
                        onTouchMove={(e) => e.preventDefault()}
                        onWheel={(e) => e.preventDefault()}
                      />
                      <div className="absolute left-0 right-0 top-16 z-50 w-full max-h-[195px] overflow-y-auto overscroll-contain bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-150 scrollbar-thin">
                        {Array.from(new Set([...Object.keys(CURRENCY_INFO), editCurrency])).map((curr) => {
                          const isSelected = curr === editCurrency;
                          return (
                            <button
                              key={curr}
                              type="button"
                              onClick={() => {
                                setEditCurrency(curr);
                                setIsEditCurrDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                                isSelected
                                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 font-bold'
                                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                              }`}
                            >
                              <span>{curr}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 flex-shrink-0 ml-1" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                    결제 금액 *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editPriceLocal}
                    onChange={(e) => setEditPriceLocal(formatNumericInputWithCommas(e.target.value))}
                    required
                    className="w-full px-3 py-2.5 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-gray-600 dark:text-gray-300 block mb-1">
                  현지 세금 { isNonShoppingCategory(editCategory) && <span className="text-rose-500 font-normal">(세금 입력 제외 대상)</span> }
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={isNonShoppingCategory(editCategory) ? "세금 제외 대상 (0원 처리)" : "0"}
                  value={isNonShoppingCategory(editCategory) ? '' : editTaxLocal}
                  onChange={(e) => setEditTaxLocal(formatNumericInputWithCommas(e.target.value))}
                  disabled={isNonShoppingCategory(editCategory)}
                  className={`w-full px-3 py-2 rounded-xl border ${
                    isNonShoppingCategory(editCategory)
                      ? 'bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 border-gray-200 dark:border-gray-700 cursor-not-allowed'
                      : 'bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700'
                  }`}
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingItemData(null)}
                  className="w-1/3 py-2.5 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 font-bold text-xs"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="w-2/3 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md"
                >
                  수정 완료
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* 영수증 추가 버튼 클릭 시 촬영 / 수기 등록 선택 옵션 모달 */}
      {showAddReceiptChoiceModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
          onClick={() => setShowAddReceiptChoiceModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xs p-5 shadow-2xl border border-gray-100 dark:border-gray-700 animate-in fade-in zoom-in-95 space-y-3"
          >
            <div className="flex justify-between items-center pb-1 border-b border-gray-100 dark:border-gray-700">
              <h3 className="font-extrabold text-sm text-gray-900 dark:text-white">
                영수증 추가 방식 선택
              </h3>
              <button
                type="button"
                onClick={() => setShowAddReceiptChoiceModal(false)}
                className="p-1 rounded-full text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowAddReceiptChoiceModal(false);
                  directCameraInputRef.current?.click();
                }}
                className="w-full p-3.5 rounded-2xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 border border-blue-200/70 dark:border-blue-800/60 flex items-center gap-3 text-left transition-all active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-blue-900 dark:text-blue-200 block">
                    영수증 촬영
                  </span>
                  <span className="text-[10.5px] text-blue-700/80 dark:text-blue-400 block mt-0.5">
                    AI 카메라로 영수증 촬영 및 자동 인식
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAddReceiptChoiceModal(false);
                  directMultiFileInputRef.current?.click();
                }}
                className="w-full p-3.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 border border-indigo-200/70 dark:border-indigo-800/60 flex items-center gap-3 text-left transition-all active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-indigo-900 dark:text-indigo-200 block">
                    파일 선택 (다중 선택)
                  </span>
                  <span className="text-[10.5px] text-indigo-700/80 dark:text-indigo-400 block mt-0.5">
                    여러 장의 영수증 파일 선택 후 AI 자동 인식
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAddReceiptChoiceModal(false);
                  setShowDirectManualModal(true);
                }}
                className="w-full p-3.5 rounded-2xl bg-gray-50 hover:bg-gray-100 dark:bg-gray-900/60 dark:hover:bg-gray-700/80 border border-gray-200/80 dark:border-gray-700 flex items-center gap-3 text-left transition-all active:scale-[0.98]"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Edit2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-gray-900 dark:text-white block">
                    수기 등록
                  </span>
                  <span className="text-[10.5px] text-gray-500 dark:text-gray-400 block mt-0.5">
                    영수증 사진 없이 품목 직접 입력
                  </span>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 직접 카메라 촬영 / 다중 파일 선택용 숨김 input 및 AI 분석 중 오버레이 */}
      <input
        ref={directCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleDirectCameraCapture}
        className="hidden"
      />
      <input
        ref={directMultiFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/jpg,image/webp,image/heic,image/*"
        multiple
        onChange={handleDirectMultiFileCapture}
        className="hidden"
      />
      {isDirectAnalyzing && (
        <div className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl px-6 py-5 shadow-2xl flex items-center gap-3 border border-gray-100 dark:border-gray-700">
            <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
            <span className="text-sm font-bold text-gray-900 dark:text-white">
              {directAnalyzeStatus}
            </span>
          </div>
        </div>
      )}

      {/* 영수증 삭제 확인 인앱 모달 (브라우저 confirm 대체) */}
      {receiptIdToDelete && (
        <div
          className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
          onClick={() => setReceiptIdToDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xs p-5 text-center shadow-2xl border border-gray-100 dark:border-gray-700 animate-in fade-in zoom-in-95 space-y-4"
          >
            <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-500 flex items-center justify-center mx-auto">
              <Trash2 className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-gray-900 dark:text-white leading-relaxed break-keep">
              이 영수증을 삭제하시겠습니까?
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReceiptIdToDelete(null)}
                className="flex-1 py-2.5 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 font-bold text-xs transition-colors"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteReceipt(receiptIdToDelete);
                  setReceiptIdToDelete(null);
                  setSelectedReceiptItemsPopup(null);
                }}
                className="flex-1 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm transition-colors"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI 영수증 분석 결과 인앱 안내 팝업 (브라우저 주소 접두 문구 없음) */}
      {directAnalysisModal && (
        <div
          className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
          onClick={() => {
            const cb = directAnalysisModal.onConfirm;
            setDirectAnalysisModal(null);
            cb?.();
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xs p-5 text-center shadow-2xl border border-gray-100 dark:border-gray-700 animate-in fade-in zoom-in-95 space-y-4"
          >
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                directAnalysisModal.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
              }`}
            >
              {directAnalysisModal.type === 'success' ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : (
                <AlertCircle className="w-6 h-6" />
              )}
            </div>
            <p className="text-sm font-bold text-gray-900 dark:text-white leading-relaxed whitespace-pre-line break-keep">
              {directAnalysisModal.message}
            </p>
            <button
              type="button"
              onClick={() => {
                const cb = directAnalysisModal.onConfirm;
                setDirectAnalysisModal(null);
                cb?.();
              }}
              className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-colors"
            >
              확인
            </button>
          </div>
        </div>
      )}

      {/* 수기 등록 선택 시 뜨는 수기 입력 모달 (구매목록에서 진입 시 현재 선택된 여행폴더의 국가명 자동 세팅) */}
      <ManualReceiptModal
        isOpen={showDirectManualModal}
        onClose={() => setShowDirectManualModal(false)}
        autoFillCountry={true}
      />
    </div>
  );
};
