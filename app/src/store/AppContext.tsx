import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { pieces as seedPieces, type Piece } from "@/data/pieces";

interface User {
  name: string;
  phone: string;
}

interface AppState {
  user: User | null;
  admin: { account: string } | null;
  allPieces: Piece[];
  claimedIds: string[];
  claimedDates: Record<string, string>;
  login: (phone: string) => void;
  logout: () => void;
  adminLogin: (account: string) => void;
  adminLogout: () => void;
  claim: (pieceId: string) => void;
  unclaim: (pieceId: string) => void;
  isClaimed: (pieceId: string) => boolean;
  rename: (name: string) => void;
  addPiece: (draft: Omit<Piece, "id" | "no" | "archivedAt" | "claimCode">) => Piece;
}

const AppContext = createContext<AppState | null>(null);

const USER_KEY = "wuxiang.user";
const ADMIN_KEY = "wuxiang.admin";
const CLAIM_KEY = "wuxiang.claimed";
const CLAIM_DATE_KEY = "wuxiang.claimDates";
const CUSTOM_KEY = "wuxiang.customPieces";

// 初始已收藏的五件（演示数据）
const INITIAL_CLAIMED = ["p0007", "p0001", "p0003", "p0005", "p0006"];

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 本机存储已满等场景：演示版静默失败，页面状态仍可用
  }
}

const today = () => new Date().toISOString().slice(0, 10);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() =>
    readJSON<User | null>(USER_KEY, null),
  );
  const [admin, setAdmin] = useState<{ account: string } | null>(() =>
    readJSON<{ account: string } | null>(ADMIN_KEY, null),
  );
  const [claimedIds, setClaimedIds] = useState<string[]>(() =>
    readJSON<string[]>(CLAIM_KEY, INITIAL_CLAIMED),
  );
  const [claimedDates, setClaimedDates] = useState<Record<string, string>>(() =>
    readJSON<Record<string, string>>(CLAIM_DATE_KEY, {}),
  );
  const [customPieces, setCustomPieces] = useState<Piece[]>(() =>
    readJSON<Piece[]>(CUSTOM_KEY, []),
  );

  const allPieces = useMemo(
    () => [...seedPieces, ...customPieces],
    [customPieces],
  );

  const login = useCallback((phone: string) => {
    const u: User = { name: "木友", phone };
    writeJSON(USER_KEY, u);
    setUser(u);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(USER_KEY);
    setUser(null);
  }, []);

  const adminLogin = useCallback((account: string) => {
    const a = { account };
    writeJSON(ADMIN_KEY, a);
    setAdmin(a);
  }, []);

  const adminLogout = useCallback(() => {
    localStorage.removeItem(ADMIN_KEY);
    setAdmin(null);
  }, []);

  const claim = useCallback((pieceId: string) => {
    setClaimedIds((prev) => {
      if (prev.includes(pieceId)) return prev;
      const next = [...prev, pieceId];
      writeJSON(CLAIM_KEY, next);
      return next;
    });
    setClaimedDates((prev) => {
      const next = { ...prev, [pieceId]: today() };
      writeJSON(CLAIM_DATE_KEY, next);
      return next;
    });
  }, []);

  const unclaim = useCallback((pieceId: string) => {
    setClaimedIds((prev) => {
      const next = prev.filter((id) => id !== pieceId);
      writeJSON(CLAIM_KEY, next);
      return next;
    });
    setClaimedDates((prev) => {
      const next = { ...prev };
      delete next[pieceId];
      writeJSON(CLAIM_DATE_KEY, next);
      return next;
    });
  }, []);

  const isClaimed = useCallback(
    (pieceId: string) => claimedIds.includes(pieceId),
    [claimedIds],
  );

  const rename = useCallback((name: string) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, name };
      writeJSON(USER_KEY, next);
      return next;
    });
  }, []);

  const addPiece = useCallback(
    (draft: Omit<Piece, "id" | "no" | "archivedAt" | "claimCode">) => {
      const maxNo = allPieces.reduce(
        (max, p) => Math.max(max, parseInt(p.no, 10) || 0),
        0,
      );
      const no = String(maxNo + 1).padStart(4, "0");
      const piece: Piece = {
        ...draft,
        id: `p${no}-${Date.now().toString(36)}`,
        no,
        archivedAt: today(),
        claimCode: String(Math.floor(1000 + Math.random() * 9000)),
      };
      setCustomPieces((prev) => {
        const next = [...prev, piece];
        writeJSON(CUSTOM_KEY, next);
        return next;
      });
      return piece;
    },
    [allPieces],
  );

  const value = useMemo(
    () => ({
      user,
      admin,
      allPieces,
      claimedIds,
      claimedDates,
      login,
      logout,
      adminLogin,
      adminLogout,
      claim,
      unclaim,
      isClaimed,
      rename,
      addPiece,
    }),
    [user, admin, allPieces, claimedIds, claimedDates, login, logout, adminLogin, adminLogout, claim, unclaim, isClaimed, rename, addPiece],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
