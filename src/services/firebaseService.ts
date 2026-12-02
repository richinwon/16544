import { 
  collection, 
  doc, 
  setDoc, 
  getDocs, 
  deleteDoc, 
  getDoc 
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase';
import type { Receipt, UserCredential } from '../types';

/**
 * [Firestore DB 구조 설계]
 * users/{username} : 계정 정보 (닉네임, 비밀번호, 설정 등)
 * users/{username}/receipts/{receiptId} : 유저별 영수증 문서들
 */

// 비동기 요청 무한 대기 방지를 위한 타임아웃 유틸리티
function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallbackValue), ms))
  ]);
}

// 1. 유저 계정 정보 가져오기 (최대 1.5초 타임아웃으로 로딩 지연 방지)
export async function getFirebaseUserCredential(username: string): Promise<UserCredential | null> {
  if (!isFirebaseConfigured || !db) return null;
  try {
    const userDocRef = doc(db, 'users', username);
    const snap = await withTimeout(getDoc(userDocRef), 1500, null);
    if (snap && snap.exists()) {
      return snap.data() as UserCredential;
    }
    return null;
  } catch (err) {
    console.error('Failed to get user credential from Firebase:', err);
    return null;
  }
}

// 2. 유저 계정 정보 저장/초기화 (최대 1.5초 타임아웃으로 무한 로딩 원천 차단)
export async function saveFirebaseUserCredential(
  username: string, 
  pass?: string, 
  extra?: {
    freeCaptureCount?: number;
    isSubscribed?: boolean;
    findQuestion?: string;
    findAnswer?: string;
    resetQuestion?: string;
    resetAnswer?: string;
  }
): Promise<boolean> {
  if (!isFirebaseConfigured || !db) return false;
  try {
    const userDocRef = doc(db, 'users', username);
    const dataToSave: any = {
      username,
      updatedAt: Date.now()
    };
    if (pass !== undefined) dataToSave.password = pass;
    if (extra?.freeCaptureCount !== undefined) dataToSave.freeCaptureCount = extra.freeCaptureCount;
    if (extra?.isSubscribed !== undefined) dataToSave.isSubscribed = extra.isSubscribed;
    if (extra?.findQuestion !== undefined) dataToSave.findQuestion = extra.findQuestion;
    if (extra?.findAnswer !== undefined) dataToSave.findAnswer = extra.findAnswer;
    if (extra?.resetQuestion !== undefined) dataToSave.resetQuestion = extra.resetQuestion;
    if (extra?.resetAnswer !== undefined) dataToSave.resetAnswer = extra.resetAnswer;

    const ok = await withTimeout(
      setDoc(userDocRef, dataToSave, { merge: true }).then(() => true),
      1500,
      false
    );
    return ok;
  } catch (err) {
    console.error('Failed to save user credential to Firebase:', err);
    return false;
  }
}

// 2-1. 유저의 구독 및 무료 촬영 카운트 업데이트
export async function updateFirebaseSubscription(
  username: string,
  freeCaptureCount: number,
  isSubscribed: boolean
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !username) return false;
  try {
    const userDocRef = doc(db, 'users', username);
    await setDoc(userDocRef, {
      freeCaptureCount,
      isSubscribed,
      updatedAt: Date.now()
    }, { merge: true });
    return true;
  } catch (err) {
    console.error('Failed to update subscription in Firebase:', err);
    return false;
  }
}

// 영수증/폴더 저장 기간: 폴더 내 최초 영수증 저장일(createdAt)로부터 30일 보관 (30일 경과 시 폴더 및 잔여 영수증 전체 자동 삭제)
export const RECEIPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function isReceiptExpired(receipt: Receipt, now: number = Date.now()): boolean {
  if (!receipt) return false;
  if (receipt.id === 'sample-receipt-1') return false;
  if (typeof receipt.createdAt === 'number' && receipt.createdAt > 0) {
    return now - receipt.createdAt > RECEIPT_RETENTION_MS;
  }
  if (typeof receipt.expiresAt === 'number') {
    return now > receipt.expiresAt;
  }
  return false;
}

/**
 * 폴더별 최초 영수증 저장일(createdAt)을 기준으로 30일이 경과한 폴더와
 * 그 폴더 내 모든 영수증을 만료 대상(expired)으로 분류합니다.
 */
export function filterExpiredFolders(
  receiptList: Receipt[],
  now: number = Date.now(),
  folderCreatedAtMap?: Record<string, number>
): {
  activeReceipts: Receipt[];
  expiredReceipts: Receipt[];
  expiredFolderNames: string[];
  updatedFolderCreatedAt: Record<string, number>;
} {
  const folderEarliestMap: Record<string, number> = { ...(folderCreatedAtMap || {}) };

  receiptList.forEach((r) => {
    if (!r || r.id === 'sample-receipt-1' || !r.folderName) return;
    const ts =
      typeof r.createdAt === 'number' && r.createdAt > 0
        ? r.createdAt
        : typeof r.expiresAt === 'number'
        ? r.expiresAt - RECEIPT_RETENTION_MS
        : 0;
    if (ts > 0) {
      if (!folderEarliestMap[r.folderName] || ts < folderEarliestMap[r.folderName]) {
        folderEarliestMap[r.folderName] = ts;
      }
    }
  });

  const expiredFolderSet = new Set<string>();
  Object.entries(folderEarliestMap).forEach(([folderName, firstSavedAt]) => {
    if (typeof firstSavedAt === 'number' && firstSavedAt > 0 && now - firstSavedAt > RECEIPT_RETENTION_MS) {
      expiredFolderSet.add(folderName);
    }
  });

  const activeReceipts: Receipt[] = [];
  const expiredReceipts: Receipt[] = [];

  receiptList.forEach((r) => {
    if (!r) return;
    if (r.id === 'sample-receipt-1') {
      activeReceipts.push(r);
      return;
    }
    if ((r.folderName && expiredFolderSet.has(r.folderName)) || isReceiptExpired(r, now)) {
      if (r.folderName) expiredFolderSet.add(r.folderName);
      expiredReceipts.push(r);
    } else {
      activeReceipts.push(r);
    }
  });

  const updatedFolderCreatedAt: Record<string, number> = {};
  Object.entries(folderEarliestMap).forEach(([folderName, ts]) => {
    if (!expiredFolderSet.has(folderName)) {
      updatedFolderCreatedAt[folderName] = ts;
    }
  });

  return {
    activeReceipts,
    expiredReceipts,
    expiredFolderNames: Array.from(expiredFolderSet),
    updatedFolderCreatedAt,
  };
}

// 폴더별 최초 저장일 메타데이터 동기화
export async function saveFirebaseFolderCreatedAt(
  username: string,
  folderCreatedAt: Record<string, number>
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !username) return false;
  try {
    const userDocRef = doc(db, 'users', username);
    await setDoc(userDocRef, { folderCreatedAt, updatedAt: Date.now() }, { merge: true });
    return true;
  } catch (err) {
    console.error('Failed to sync folderCreatedAt to Firebase:', err);
    return false;
  }
}

// 3. 유저의 전체 영수증 목록 로드 (폴더별 최초 영수증 저장일로부터 30일 경과한 폴더 및 영수증 자동 삭제)
export async function loadFirebaseReceipts(username: string): Promise<Receipt[]> {
  if (!isFirebaseConfigured || !db || !username) return [];
  try {
    const userDocRef = doc(db, 'users', username);
    const userSnap = await withTimeout(getDoc(userDocRef), 1500, null);
    const remoteFolderCreatedAt: Record<string, number> =
      userSnap && userSnap.exists() && userSnap.data()?.folderCreatedAt
        ? (userSnap.data().folderCreatedAt as Record<string, number>)
        : {};

    const receiptsColRef = collection(db, 'users', username, 'receipts');
    const snap = await getDocs(receiptsColRef);
    const allReceipts: Receipt[] = [];
    const docRefById = new Map<string, any>();

    snap.forEach((d) => {
      const data = d.data() as Receipt;
      allReceipts.push(data);
      docRefById.set(data.id || d.id, d.ref);
    });

    const now = Date.now();
    const { activeReceipts, expiredReceipts, expiredFolderNames, updatedFolderCreatedAt } =
      filterExpiredFolders(allReceipts, now, remoteFolderCreatedAt);

    if (expiredReceipts.length > 0) {
      const expiredDeletions = expiredReceipts
        .map((r) => docRefById.get(r.id))
        .filter(Boolean)
        .map((ref) => deleteDoc(ref));

      Promise.all(expiredDeletions).catch((err) =>
        console.warn('Failed to auto-purge expired folder receipts from Firebase:', err)
      );
    }

    if (expiredFolderNames.length > 0) {
      saveFirebaseFolderCreatedAt(username, updatedFolderCreatedAt).catch(() => {});
    }

    // 최신순 정렬
    return activeReceipts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (err) {
    console.error('Failed to load receipts from Firebase:', err);
    return [];
  }
}

// 4. 단일 영수증 저장/수정 (undefined 필드 제거, 30일 보관 만료일 설정 및 1MB 문서 한도 초과 방지)
export async function saveFirebaseReceipt(username: string, receipt: Receipt): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !username) return false;
  try {
    if (isReceiptExpired(receipt)) {
      await deleteFirebaseReceipt(username, receipt.id);
      return false;
    }
    const receiptDocRef = doc(db, 'users', username, 'receipts', receipt.id);
    const createdAt = (typeof receipt.createdAt === 'number' && receipt.createdAt > 0) ? receipt.createdAt : Date.now();
    const expiresAt = createdAt + RECEIPT_RETENTION_MS;
    const sanitized = JSON.parse(JSON.stringify({
      ...receipt,
      createdAt,
      expiresAt,
      expireAt: new Date(expiresAt).toISOString(), // Firestore TTL 정책 호환용 (최초 저장일 기준 30일)
    }));
    if (sanitized.imageUrl && sanitized.imageUrl.length > 700000) {
      delete sanitized.imageUrl;
    }
    await setDoc(receiptDocRef, sanitized, { merge: true });
    return true;
  } catch (err) {
    console.error('Failed to save receipt to Firebase:', err);
    return false;
  }
}

// 5. 단일 영수증 삭제
export async function deleteFirebaseReceipt(username: string, receiptId: string): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !username) return false;
  try {
    const receiptDocRef = doc(db, 'users', username, 'receipts', receiptId);
    await deleteDoc(receiptDocRef);
    return true;
  } catch (err) {
    console.error('Failed to delete receipt from Firebase:', err);
    return false;
  }
}

// 5-1. 특정 폴더 및 폴더 내 모든 영수증 삭제
export async function deleteFirebaseFolder(
  username: string,
  folderName: string,
  knownReceiptIds: string[] = []
): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !username || !folderName) return false;
  try {
    const receiptsColRef = collection(db, 'users', username, 'receipts');
    const snap = await withTimeout(getDocs(receiptsColRef), 2500, null);
    const idSet = new Set(knownReceiptIds);
    const deletions: Promise<void>[] = [];

    if (snap) {
      snap.forEach((d) => {
        const data = d.data() as Receipt;
        if (data?.folderName === folderName || idSet.has(d.id) || (data?.id && idSet.has(data.id))) {
          deletions.push(deleteDoc(d.ref));
          idSet.delete(d.id);
          if (data?.id) idSet.delete(data.id);
        }
      });
    }

    // 스캔에서 놓쳤거나 타임아웃된 경우 알려진 ID도 직접 삭제 시도
    idSet.forEach((rid) => {
      if (rid && rid !== 'sample-receipt-1') {
        deletions.push(deleteDoc(doc(db!, 'users', username, 'receipts', rid)));
      }
    });

    if (deletions.length > 0) {
      await Promise.all(deletions);
    }

    // 유저 문서의 folderCreatedAt 메타데이터에서도 해당 폴더 제거
    const userDocRef = doc(db, 'users', username);
    const userSnap = await withTimeout(getDoc(userDocRef), 1500, null);
    if (userSnap && userSnap.exists() && userSnap.data()?.folderCreatedAt) {
      const nextMap = { ...(userSnap.data().folderCreatedAt as Record<string, number>) };
      if (folderName in nextMap) {
        delete nextMap[folderName];
        await setDoc(userDocRef, { folderCreatedAt: nextMap, updatedAt: Date.now() }, { merge: true });
      }
    }

    return true;
  } catch (err) {
    console.error('Failed to delete folder from Firebase:', err);
    return false;
  }
}

// 6. 특정 유저 계정 및 하위 영수증 전체 삭제
export async function deleteFirebaseUserAccount(username: string): Promise<boolean> {
  if (!isFirebaseConfigured || !db || !username) return false;
  try {
    const receiptsColRef = collection(db, 'users', username, 'receipts');
    const snap = await withTimeout(getDocs(receiptsColRef), 2000, null);
    if (snap) {
      const deletions: Promise<void>[] = [];
      snap.forEach((d) => {
        deletions.push(deleteDoc(d.ref));
      });
      await Promise.all(deletions);
    }
    const userDocRef = doc(db, 'users', username);
    await withTimeout(deleteDoc(userDocRef), 1500, undefined);
    return true;
  } catch (err) {
    console.error('Failed to delete user account from Firebase:', err);
    return false;
  }
}
