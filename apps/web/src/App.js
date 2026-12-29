import React, { useState, useEffect, createContext, useContext, useCallback, useMemo, Component } from 'react';
import { MessageCircle, User, LogOut, Camera } from 'lucide-react';
import { Camera as CapacitorCamera, CameraResultType, CameraSource, CameraDirection } from '@capacitor/camera';
import firebaseNative from './services/firebaseNative';
import AdminDashboard from './components/AdminDashboard';
import SkeletonCard from './components/SkeletonCard';
import { SwipeFeedback, LoadingSpinner, MatchSuccessAnimation } from './components/SwipeFeedback';
import { DataService } from './utils/dataIntegration';
import { testImageGeneration } from './utils/dataSeeding';
import { SUPPORTED_CITIES, NEARBY_MILES, milesToNearestChosen } from './data/cities';
// Firebase Auth Integration - Safe version with fallbacks
import { useAuth } from './contexts/AuthContextNative';
import AuthModal from './components/AuthModal';
// Complete data persistence system
import { getDataManager } from './utils/dataPersistence';
// Extracted UI components and utilities (no behavior change)
import SecurityUtils from './utils/securityUtils';
import OnboardingButtonBar from './components/OnboardingButtonBar';
import BottomNavigation from './components/BottomNavigation';
import CloseButton from './components/CloseButton';
import LoadingScreen from './components/LoadingScreen';
import ErrorScreen from './components/ErrorScreen';
import { publishListing } from './utils/publishListing';
import { shareListing, sharedItemIdFromUrl } from './utils/shareListing';
import { setMonitoringUser, reportError } from './services/monitoring';
import { isPhotoAllowed, warmUpPhotoCheck, BLOCKED_PHOTO_MESSAGE } from './utils/photoCheck';
import { T, badgeFor } from './theme';
import Glyph from './components/Glyph';
import SafetySheet from './components/SafetySheet';
import { SUPPORT_EMAIL, LEGAL_SITE } from './config/contact';
import { SCREENSHOT_DEMO, DEMO_ITEMS, SCREENSHOT_START } from './config/screenshotDemo';

// Safely parse a JSON value from localStorage. `|| '{}'` only covers a MISSING
// key, not a corrupt/truncated value — an unguarded JSON.parse in a render or
// event handler would throw and crash the app via the ErrorBoundary.
const safeParseLocal = (key, fallback = {}) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.warn('[storage] failed to parse', key, '-', e?.message);
    return fallback;
  }
};

// Downscale a (potentially huge, full-resolution) image data URL to a bounded
// JPEG via canvas. Library photos come in at full size, which bloats listings
// past Firestore's ~1MB doc limit (so saved/listed items silently fail to
// persist). The camera plugin already downscales; this brings library photos in
// line. Falls back to the original on any error.
// Demo/seeded listings (stock photos, seller ids like 'seller1') have no real
// seller behind them. Real listings carry a Firebase uid (28 chars).
const isSampleItem = (item) => !(item && typeof item.seller_id === 'string' && item.seller_id.length >= 20);

// Listings, seed data, onboarding and auto-fill each name categories
// differently ('👟 Sneakers', 'Home & Garden', 'shoes'...). Map any of them to
// the onboarding ids so preferences and listings can actually be compared.
const CATEGORY_ALIASES = {
  electronics: 'electronics', clothing: 'clothing', fashion: 'clothing', apparel: 'clothing',
  shoes: 'shoes', sneakers: 'shoes', home: 'home', garden: 'home',
  sports: 'sports', fitness: 'sports', outdoors: 'sports', books: 'books', media: 'books',
  toys: 'toys', games: 'toys', beauty: 'beauty', health: 'beauty', automotive: 'automotive',
  jewelry: 'jewelry', baby: 'baby', kids: 'baby', tools: 'tools', hardware: 'tools',
  music: 'music', musical: 'music', art: 'art', crafts: 'art', furniture: 'furniture',
  vintage: 'vintage', collectibles: 'vintage'
};
// Categories a seller can pick (same ids as onboarding preferences).
const SELL_CATEGORIES = [
  ['electronics', 'Electronics'], ['clothing', 'Clothing'], ['shoes', 'Shoes'], ['home', 'Home & Garden'],
  ['furniture', 'Furniture'], ['sports', 'Sports & Outdoors'], ['books', 'Books'], ['toys', 'Toys & Games'],
  ['beauty', 'Beauty & Health'], ['automotive', 'Automotive'], ['jewelry', 'Jewelry'], ['baby', 'Baby & Kids'],
  ['tools', 'Tools & DIY'], ['music', 'Music'], ['art', 'Art & Crafts'], ['vintage', 'Vintage & Collectibles']
];

const normalizeCategory = (category) => {
  const words = String(category || '').toLowerCase().match(/[a-z]+/g) || [];
  for (const w of words) if (CATEGORY_ALIASES[w]) return CATEGORY_ALIASES[w];
  return null;
};

const downscaleDataUrl = (dataUrl, maxDim = 1200, quality = 0.7) => new Promise((resolve) => {
  try {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) { height = Math.round((height * maxDim) / width); width = maxDim; }
          else { width = Math.round((width * maxDim) / height); height = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  } catch {
    resolve(dataUrl);
  }
});

// Inline shared data for Capacitor compatibility


const categories = [
  '👟 Sneakers',
  '👕 Vintage',
  '📱 Electronics',
  '🏠 Home',
  '📚 Books',
  '💪 Fitness'
];

// Enhanced Firebase Auth Integration
if (typeof window !== 'undefined') {
  // SECURITY: Move to environment variables in production
  const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCgmWYvEGhC9F2mzJ-azIEWusxRvRS9V2I",
  authDomain: "swipecity-marketplace.firebaseapp.com",
  projectId: "swipecity-marketplace",
  storageBucket: "swipecity-marketplace.firebasestorage.app",
  messagingSenderId: "360980103663",
  appId: "1:360980103663:web:6c03696d617a6186fe361a"
  };

  window.initFirebaseAuth = async () => {
    try {
      if (!window.firebase) {
        const script = document.createElement('script');
        script.src = 'https://www.gstatic.com/firebasejs/9.22.1/firebase-app-compat.js';
        document.head.appendChild(script);
        await new Promise((resolve, reject) => {
          script.onload = resolve;
          script.onerror = reject;
          // SECURITY: Add timeout to prevent hanging
          setTimeout(() => reject(new Error('Firebase script load timeout')), 10000);
        });
        
        const authScript = document.createElement('script');
        authScript.src = 'https://www.gstatic.com/firebasejs/9.22.1/firebase-auth-compat.js';
        document.head.appendChild(authScript);
        await new Promise((resolve, reject) => {
          authScript.onload = resolve;
          authScript.onerror = reject;
          setTimeout(() => reject(new Error('Firebase auth script load timeout')), 10000);
        });
      }
      
      if (window.firebase && !window.firebase.apps.length) {
        window.firebase.initializeApp(FIREBASE_CONFIG);
      }
    } catch (error) {
      console.error('❌ Firebase Error:', error);
      // SECURITY: Don't expose internal errors to users
      throw new Error('Authentication service temporarily unavailable');
    }
  };
  
  window.initFirebaseAuth();
}

// Global auth state management
let globalUser = null;
const authListeners = new Set();

const setGlobalUser = (user) => {
  globalUser = user;
  
  if (user) {
    // Store in localStorage for persistence. Guarded: a large value (e.g. a
    // profile-photo data URL) can exceed the WebView's ~5MB quota, and an
    // uncaught QuotaExceededError here crashes the whole app via the
    // ErrorBoundary on relaunch. Persistence is best-effort.
    try {
      localStorage.setItem('swipecity_user', JSON.stringify(user));
    } catch (e) {
      console.warn('[storage] could not persist swipecity_user:', e?.message);
    }

    // Also save to Firebase if the user has an ID
    if (user.id) {
      // Save to Firebase in background (non-blocking)
      try {
        if (window.firebaseService && window.firebaseService.updateUser) {
          window.firebaseService.updateUser(user.id, {
            email: user.email,
            name: user.name,
            avatar_url: user.avatar_url,
            onboardingComplete: user.onboardingComplete,
            preferences: user.preferences,
            updatedAt: new Date().toISOString()
          }).catch(error => {
            console.warn('Failed to save user to Firebase:', error);
            // Continue anyway - localStorage backup is available
          });
        }
      } catch (error) {
        console.warn('Firebase service not available for user save:', error);
      }
    }
  } else {
    localStorage.removeItem('swipecity_user');
  }
  
  authListeners.forEach(listener => listener(user));
};

// Expose setGlobalUser to window for AuthContextNative
if (typeof window !== 'undefined') {
  window.setGlobalUser = setGlobalUser;
}

const useAuthState = () => {
  const [user, setUser] = useState(null);
  
  useEffect(() => {
    // Load user from localStorage on app start
    try {
      const savedUser = localStorage.getItem('swipecity_user');
      if (savedUser) {
        const parsedUser = JSON.parse(savedUser);
        setGlobalUser(parsedUser);
        setUser(parsedUser); // Set local state immediately
      }
    } catch (error) {
      console.error('Failed to load user from localStorage:', error);
      localStorage.removeItem('swipecity_user');
    }
    
    // Set up listener for future changes
    const listener = (newUser) => {
      setUser(newUser);
    };
    authListeners.add(listener);
    
    // If globalUser was already set, use it
    if (globalUser) {
      setUser(globalUser);
    }
    
    return () => authListeners.delete(listener);
  }, []);
  
  return user;
};

// Local auth context commented out - using Firebase auth from './contexts/AuthContext'
// const AuthContext = createContext({});

/* const AuthProvider = ({ children }) => {
  const user = useAuthState();
  
  const signOut = useCallback(() => {
    setGlobalUser(null);
    localStorage.removeItem('swipecity_user');
  }, []);

  const updateUserPreferences = useCallback(async (preferences) => {
    if (!user?.id) {
      throw new Error('User not authenticated');
    }
    
    try {
      // For now, store locally. In production, save to Firebase
      const updatedUser = {
        ...user,
        ...preferences
      };
      setGlobalUser(updatedUser);
      
      return { success: true };
    } catch (error) {
      console.error('Failed to update user preferences:', error);
      throw error;
    }
  }, [user]);

  const needsOnboarding = user && !user.onboardingComplete;
  

  const value = {
    user,
    signOut,
    updateUserPreferences,
    isAuthenticated: Boolean(user),
    needsOnboarding
  };

  return React.createElement(AuthContext.Provider, { value }, children);
}; */

// useAuth is now imported from './contexts/AuthContext'

const SwipeMarketplace = () => {
  
  // Environment detection for development features - STRICT production mode
  const isDevelopment = process.env.NODE_ENV === 'development' && (
                       window.location.hostname === 'localhost' ||
                       window.location.hostname === '127.0.0.1' ||
                       window.location.protocol === 'http:' ||
                       window.location.search.includes('dev=true')
                     );
                     

    const { 
      user, 
      userProfile,
      loading: authLoading,
      error: authError,
      isAuthenticated, 
      needsOnboarding, 
      signOut,
      deleteAccount,
      reauthenticate,
      saveItem: saveItemToProfile,
      removeSavedItem: removeSavedItemFromProfile,
      likeItem: likeItemToProfile,
      savePreferences,
      setUser,
      setUserProfile,
      saveChats,
      loadChats
    } = useAuth();
    
    console.log('🚀 useAuth hook completed, user:', !!user, 'loading:', authLoading);
  
  // Debug: Log user object from AuthContext every render
  // Initialize data manager for current user
  
  // Auth state sync fix
  useEffect(() => {
    if (user && !isAuthenticated) {
      // Force trigger auth listeners
      authListeners.forEach(listener => listener(user));
    }
  }, [user, isAuthenticated]);

  // Sync auth states from modal
  useEffect(() => {
    const interval = setInterval(() => {
      const authModalUser = window.authModalUser; // Will be set by AuthModal
      if (authModalUser && !user) {
        setGlobalUser(authModalUser);
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [user]);
  
  const dataManager = user?.email ? getDataManager(user.email) : null;
  

  // openChat function moved to after updateState definition to avoid temporal dead zone
  
  // State for seeded items from admin dashboard
  const [seededItems, setSeededItems] = useState([]);
  const [loadingItems, setLoadingItems] = useState(true);
  const [performanceStats, setPerformanceStats] = useState({
    swipeCount: 0,
    lastSwipeTime: 0,
    avgSwipeTime: 0,
    showStats: false
  });
  
  // Animations always enabled
  const [showSwipeFeedback, setShowSwipeFeedback] = useState(null);
  const [showMatchAnimation, setShowMatchAnimation] = useState(false);
  
  // Debug logging with platform detection
  const platform = window.Capacitor?.getPlatform?.() || 'web';
  console.log(`[${platform.toUpperCase()}] SwipeMarketplace render:`, { 
    user: user ? { id: user.id, uid: user.uid, email: user.email, onboardingComplete: user.onboardingComplete } : null, 
    isAuthenticated, 
    needsOnboarding,
    userExists: !!user,
    loading: authLoading,
    error: authError,
    platform
  });
  
  // iOS-specific debugging
  if (platform === 'ios') {
    console.log('[iOS] Loading state:', authLoading, 'Error:', authError);
    console.log('[iOS] Firebase services available:', !!window.firebaseServices);
    console.log('[iOS] User auth state:', { isAuthenticated, needsOnboarding });
  }
  
  const [appState, setAppState] = useState({
    currentMode: SCREENSHOT_START.mode, // 'buyer' except in the screenshot-only build
    currentView: 'swipe', // swipe, chats, profile
    currentItemIndex: 0,
    showAuthModal: false, // Only show when user tries protected actions
    showChats: false,
    showProfile: false,
    showMyListings: false,
    showSavedItems: false,
    savedItemsSearchQuery: '',
    email: '',
    loading: false,
    selectedCategories: [],
    priceRange: '',
    shoppingStyle: '',
    onboardingStep: 1,
    // New onboarding fields
    searchKeywords: '',
    selectedShoppingCategories: [], // For category selection
    minPrice: 10,
    maxPrice: 500,
    searchRadius: 15,
    // Cities the buyer wants to shop in (canonical strings from SUPPORTED_CITIES).
    // Empty array means "all cities" — the feed shows everything so it's never empty.
    selectedCities: [],
    conditionPreference: 'any',
    wantDealAlerts: false,
    showSwipeTutorial: false,
    hasSeenTutorial: false,
    hasSeenBuyModeTutorial: false,
    dragOffset: { x: 0, y: 0 },
    isDragging: false,
    showMatchAnimation: false,
    matchedItem: null,
    dailySwipeCount: 0,
    dailyLikeCount: 0,
    dailySaveCount: 0,
    maxDailySwipes: 50,
    maxDailyLikes: 50,
    maxDailySaves: 20,
    savedItems: [],
    likedItems: [],
    showLimitModal: false,
    limitModalType: null,
    lastActionTime: 0,
    actionCooldown: 300,
    startPos: null,
    // Admin dashboard
    showAdminDashboard: false,
    // Legal documents
    showPrivacyPolicy: false,
    showTermsOfService: false,
    activeChat: null,
    newMessage: '',
    chats: [], // Will be loaded using DataManager
    showAddItem: false,
    selectedImages: [],
    newItemTitle: '',
    newItemPrice: '',
    newItemDescription: '',
    newItemCondition: '', newItemCategory: '', aiPriceHint: '',
    newItemCity: '',
    lastPassedItem: null,
    canUndo: false,
    showEditModal: false,
    editingListing: null,
    editTitle: '',
    editPrice: '',
    editDescription: '',
    editCondition: '',
    editImages: [],
    // Bot prevention & reporting
    showCameraCapture: false,
    reportedItems: new Set(),
    blockedUsers: [],
    hiddenItems: [],
    userReportCount: 0,
    showReportModal: false,
    reportingItem: null,
    selectedReportReason: '',
    editingBio: false,
    tempBio: '',
    savedBio: '',
    userListings: [
      // User's real listings will be added here when they create them
    ],
    buyerInterests: [
      // Real buyer interests will be added here when users express interest
    ], // { itemId, buyerId, buyerName, buyerAvatar, timestamp }
    showInterestConfirmation: false,
    interestedItem: null,
    toast: null,
    myInterests: [],
    showSettings: false,
    settingsCategories: [],
    settingsPriceRange: 0,
    settingsLocationRadius: 10,
    settingsShoppingStyle: 0,
    // User database with reviews and safety info
    users: {
      'seller1': {
        id: 'seller1',
        name: 'Mike Chen',
        avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-08-15',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: true,
        facebookVerified: true,
        linkedinVerified: false,
        backgroundCheck: true,
        trustScore: 98,
        totalSales: 28,
        totalPurchases: 15,
        rating: 4.8,
        reviewCount: 23,
        responseTime: '2.3h',
        location: 'San Francisco, CA',
        badges: ['verified', 'top-seller', 'fast-responder', 'trust-verified'],
        reviews: [
          {
            id: 'rev_1',
            reviewerId: 'buyer_1',
            reviewerName: 'Alex Chen',
            reviewerAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&h=150&fit=crop&crop=face',
            rating: 5,
            comment: 'Great seller! Item exactly as described and shipped super fast. Would definitely buy from again.',
            date: '2024-01-15',
            transactionType: 'seller'
          },
          {
            id: 'rev_2', 
            reviewerId: 'buyer_3',
            reviewerName: 'David Kim',
            reviewerAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&h=150&fit=crop&crop=face',
            rating: 5,
            comment: 'Excellent communication and fast shipping. Item was in perfect condition!',
            date: '2024-01-10',
            transactionType: 'seller'
          },
          {
            id: 'rev_3',
            reviewerId: 'seller2',
            reviewerName: 'Emma Johnson', 
            reviewerAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=150&h=150&fit=crop&crop=face',
            rating: 4,
            comment: 'Quick and smooth transaction. Very reliable buyer!',
            date: '2024-01-08',
            transactionType: 'buyer'
          }
        ]
      },
      'buyer_1': {
        id: 'buyer_1', 
        name: 'Alex Chen',
        avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-11-20',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: false,
        facebookVerified: true,
        linkedinVerified: true,
        backgroundCheck: false,
        trustScore: 87,
        totalSales: 5,
        totalPurchases: 12,
        rating: 4.6,
        reviewCount: 8,
        responseTime: '1.8h',
        location: 'Berkeley, CA',
        badges: ['verified', 'reliable-buyer', 'social-verified'],
        reviews: [
          {
            id: 'rev_4',
            reviewerId: 'seller1',
            reviewerName: 'Mike Chen',
            reviewerAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
            rating: 5,
            comment: 'Alex was great to work with! Payment was instant and pickup was smooth.',
            date: '2024-01-12',
            transactionType: 'buyer'
          },
          {
            id: 'rev_5',
            reviewerId: 'seller3',
            reviewerName: 'Lisa Park',
            reviewerAvatar: 'https://images.unsplash.com/photo-1544725176-7c40e5a71c5e?w=150&h=150&fit=crop&crop=face',
            rating: 4,
            comment: 'Professional and punctual. Would sell to again!',
            date: '2024-01-05',
            transactionType: 'buyer'
          }
        ]
      },
      'buyer_2': {
        id: 'buyer_2',
        name: 'Sarah Wilson', 
        avatar: 'https://images.unsplash.com/photo-1494790108755-2616b612b786?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-12-10',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: true,
        facebookVerified: true,
        linkedinVerified: true,
        backgroundCheck: true,
        trustScore: 95,
        totalSales: 8,
        totalPurchases: 22,
        rating: 4.9,
        reviewCount: 15,
        responseTime: '45m',
        location: 'San Jose, CA',
        badges: ['verified', 'super-buyer', 'fast-responder', 'trust-verified', 'premium'],
        reviews: [
          {
            id: 'rev_6',
            reviewerId: 'seller1',
            reviewerName: 'Mike Chen', 
            reviewerAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
            rating: 5,
            comment: 'Sarah is an amazing buyer! Always pays promptly and very easy to communicate with.',
            date: '2024-01-14',
            transactionType: 'buyer'
          },
          {
            id: 'rev_7',
            reviewerId: 'seller4',
            reviewerName: 'John Martinez',
            reviewerAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&h=150&fit=crop&crop=face',
            rating: 5,
            comment: 'Perfect transaction! Sarah was very understanding and flexible with scheduling.',
            date: '2024-01-11',
            transactionType: 'buyer'
          }
        ]
      },
      'buyer_3': {
        id: 'buyer_3',
        name: 'David Kim',
        avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-10-15',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: false,
        facebookVerified: false,
        linkedinVerified: true,
        backgroundCheck: false,
        trustScore: 78,
        totalSales: 3,
        totalPurchases: 7,
        rating: 4.2,
        reviewCount: 5,
        responseTime: '2.5h',
        location: 'Oakland, CA',
        badges: ['verified', 'new-buyer']
      },
      'buyer_4': {
        id: 'buyer_4',
        name: 'Emily Rodriguez',
        avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-09-28',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: true,
        facebookVerified: true,
        linkedinVerified: false,
        backgroundCheck: true,
        trustScore: 92,
        totalSales: 6,
        totalPurchases: 18,
        rating: 4.7,
        reviewCount: 12,
        responseTime: '1.2h',
        location: 'Fremont, CA',
        badges: ['verified', 'reliable-buyer', 'trust-verified']
      },
      'buyer_5': {
        id: 'buyer_5',
        name: 'Marcus Johnson',
        avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-11-05',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: false,
        facebookVerified: true,
        linkedinVerified: true,
        backgroundCheck: false,
        trustScore: 85,
        totalSales: 4,
        totalPurchases: 14,
        rating: 4.5,
        reviewCount: 9,
        responseTime: '1.5h',
        location: 'San Mateo, CA',
        badges: ['verified', 'social-verified']
      },
      'buyer_6': {
        id: 'buyer_6',
        name: 'Jessica Taylor',
        avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&h=150&fit=crop&crop=face',
        joinDate: '2023-12-20',
        verified: true,
        phoneVerified: true,
        emailVerified: true,
        idVerified: true,
        facebookVerified: false,
        linkedinVerified: false,
        backgroundCheck: true,
        trustScore: 90,
        totalSales: 7,
        totalPurchases: 20,
        rating: 4.8,
        reviewCount: 13,
        responseTime: '1h',
        location: 'Mountain View, CA',
        badges: ['verified', 'fast-responder', 'trust-verified']
      }
    }
  });

  // A listing opened from a shared link (?item=<id>) shows first in the feed.
  const [sharedItemId] = useState(() => sharedItemIdFromUrl());

  const items = useMemo(() => {
    // Real listings only. The built-in sample listings were removed for launch:
    // an empty feed shows "Nothing for sale yet" instead of fake items.
    // (SCREENSHOT_DEMO is a simulator-only build used for App Store screenshots.)
    let sourceItems = SCREENSHOT_DEMO ? DEMO_ITEMS : seededItems.filter(item => !isSampleItem(item));

    // Don't show the user their OWN listings in the buy feed.
    if (user?.uid) {
      sourceItems = sourceItems.filter(item => item.seller_id !== user.uid);
    }

    // Hide listings the user reported and everything from users they blocked.
    const blocked = new Set([...(user?.blockedUsers || []), ...appState.blockedUsers]);
    const hidden = new Set([...(user?.hiddenItems || []), ...appState.hiddenItems, ...appState.reportedItems]);
    if (blocked.size || hidden.size) {
      sourceItems = sourceItems.filter(item => !blocked.has(item.seller_id) && !hidden.has(item.id));
    }

    // City filter: only show listings in the cities the buyer chose. An empty
    // selection means "all cities" so the feed is never accidentally empty.
    // Listings carry their city as either `city` (seller-posted) or `location`
    // (seeded data) — check both.
    // Nearby cities count too: a Raleigh buyer also sees Cary, Durham and
    // Chapel Hill listings (within NEARBY_MILES, city center to city center).
    const cityFilter = appState.selectedCities;
    if (cityFilter && cityFilter.length > 0) {
      sourceItems = sourceItems.filter(item => {
        const place = item.city || item.location;
        if (cityFilter.includes(place)) return true;
        const miles = milesToNearestChosen(place, cityFilter);
        return miles !== null && miles <= NEARBY_MILES;
      });
    }

    // Load learned swipe preferences
    let swipeData = {};
    if (user?.uid) {
      try {
        const swipeDataKey = `swipecity_swipe_learning_${user.uid}`;
        const existing = localStorage.getItem(swipeDataKey);
        swipeData = existing ? JSON.parse(existing) : {};
      } catch (e) {
        console.log('Error loading swipe data:', e);
      }
    }
    
    // Chosen categories (onboarding / settings). Older accounts stored numeric
    // indexes, which never matched anything — ignore those.
    const preferred = (user?.preferences?.categories || []).filter(c => typeof c === 'string');

    const prefs = user?.preferences || {};
    const budgetMin = Number.isFinite(Number(prefs.minPrice)) && prefs.minPrice !== undefined ? Number(prefs.minPrice) : -Infinity;
    const budgetMax = Number.isFinite(Number(prefs.maxPrice)) && prefs.maxPrice !== undefined ? Number(prefs.maxPrice) : Infinity;
    const allowedConditions = ({
      new: ['new'],
      'like-new': ['new', 'like-new'],
      good: ['new', 'like-new', 'good']
    })[prefs.conditionPreference] || null;

    return sourceItems
      .map(item => {
        const cat = normalizeCategory(item.category);
        const isPreferredCategory = preferred.length > 0 && preferred.includes(cat);

        // Learned preference from swipes in this category (after 5+ swipes).
        let learnedScore = 0.5;
        const categorySwipeData = cat ? swipeData[cat] : null;
        if (categorySwipeData && categorySwipeData.total >= 5) {
          learnedScore = categorySwipeData.likes / categorySwipeData.total;
        }

        let finalScore = item.algorithmScore || 0.8;
        // No picks = no penalty; otherwise boost what they asked for.
        if (preferred.length > 0 && !isPreferredCategory) finalScore *= 0.3;
        // Real listings ahead of demo ones.
        if (isSampleItem(item)) finalScore *= 0.5;
        // Budget and condition preferences: matching items first, the rest
        // pushed to the back (not hidden, so a thin local feed never empties).
        const price = parseFloat(item.price);
        if (Number.isFinite(price) && (price < budgetMin || price > budgetMax)) finalScore *= 0.1;
        if (allowedConditions && item.condition && !allowedConditions.includes(item.condition)) finalScore *= 0.1;

        // Nearest first: listings in the buyer's own city keep full score,
        // nearby cities lose up to 40% at NEARBY_MILES.
        const milesAway = milesToNearestChosen(item.city || item.location, cityFilter);
        if (milesAway !== null) finalScore *= 1 - 0.4 * Math.min(milesAway, NEARBY_MILES) / NEARBY_MILES;

        const learnedWeight = categorySwipeData ? Math.min(categorySwipeData.total / 20, 0.7) : 0;
        finalScore = (finalScore * (1 - learnedWeight)) + (learnedScore * 0.8 * learnedWeight);

        return {
          ...item,
          algorithmScore: finalScore,
          milesAway
        };
      })
      .sort((a, b) => (b.algorithmScore || 0) - (a.algorithmScore || 0))
      // Opened from a shared link (?item=<id>): that listing goes first.
      .sort((a, b) => (b.id === sharedItemId) - (a.id === sharedItemId));
  }, [sharedItemId, user?.preferences?.categories, user?.preferences?.minPrice, user?.preferences?.maxPrice, user?.preferences?.conditionPreference, user?.uid, user?.blockedUsers, user?.hiddenItems, seededItems, appState.selectedCities, appState.blockedUsers, appState.hiddenItems, appState.reportedItems]);
  const currentItem = items[appState.currentItemIndex] || null;

  const updateState = useCallback((updates) => {
    setAppState(prev => ({ ...prev, ...updates }));
  }, []);

  // Hydrate saved items from the user's persisted profile on load, so a buyer's
  // saved items survive relaunch (they are now persisted via saveItemToProfile).
  // Loop-safe: once appState.savedItems is populated the condition is false.
  // NOTE: must be declared AFTER appState/updateState — referencing them in the
  // deps array before their declaration throws a temporal-dead-zone error.
  // Run ONCE (ref-guarded). The earlier version re-hydrated whenever savedItems
  // hit empty, which made removing your last saved item re-appear ("remove does
  // nothing"). Removal is now persisted via removeSavedItem, so hydrate only the
  // first time the profile reports saved items.
  // When a panel opened from the bottom bar (Profile, Chats) is closed by its
  // own close button, go back to the feed so the swipe controls and the Buy
  // tab return.
  useEffect(() => {
    const v = appState.currentView;
    const profileGone = v === 'profile' && !appState.showProfile && !appState.showSettings && !appState.showMyListings;
    const chatsGone = v === 'chats' && !appState.showChats && !appState.activeChat;
    if (profileGone || chatsGone) updateState({ currentView: 'swipe' });
  }, [appState.currentView, appState.showProfile, appState.showSettings, appState.showMyListings, appState.showChats, appState.activeChat, updateState]);

  const savedItemsHydrated = React.useRef(false);
  useEffect(() => {
    if (savedItemsHydrated.current) return;
    const profileSaved = userProfile?.savedItems;
    if (Array.isArray(profileSaved) && profileSaved.length > 0) {
      savedItemsHydrated.current = true;
      updateState({ savedItems: profileSaved });
    }
  }, [userProfile?.savedItems, updateState]);

  // Hydrate the seller's own listings so they survive a force-quit relaunch and
  // reappear in both "My Listings" and the buyer feed.
  //
  // Resilience notes (this is what fixes the "My Listings empty after relaunch"
  // bug):
  //  - The latch is set to the SIGNED-IN UID *only after* we actually obtain a
  //    non-empty merged result. The old code latched a boolean `true`
  //    synchronously *before* the async merge, so if every source happened to
  //    return empty on a cold launch (a stale-token race: the restored ID token
  //    is being refreshed concurrently by AuthContext's getUserProfile, so the
  //    feed's getActiveItems and getMyItems can both transiently 401/empty), the
  //    hydration latched permanently and never retried — leaving My Listings
  //    empty for the whole session even though the listing exists in Firestore.
  //    Keying the latch off the uid (not a bool) and only latching on success
  //    lets the effect re-run when `seededItems` later updates (e.g. after the
  //    token refreshes and the feed reloads) and finally find the listing.
  //  - We always merge over the CURRENT userListings, so a late-arriving source
  //    never drops items the user already saw this session.
  const myListingsHydratedUid = React.useRef(null);
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || loadingItems) return;
    if (myListingsHydratedUid.current === uid) return; // already hydrated this account
    (async () => {
      const byId = new Map();
      const add = (arr) => (arr || []).forEach(i => { if (i && i.id) byId.set(i.id, i); });

      // 0) Anything already in state this session (never lose what's shown).
      add(appState.userListings);

      // 1) Local copy (fast / offline / survives a backend outage).
      try {
        const raw = localStorage.getItem('swipecity_my_listings_' + uid);
        add(raw ? JSON.parse(raw) : []);
      } catch (e) {}

      // 2) From the already-loaded feed — getActiveItems returned ALL active
      //    listings (proven working), so the seller's own active ones are in
      //    there. Reliable and avoids any query-rule edge case.
      add((seededItems || []).filter(i => i.seller_id === uid));

      // 3) Backend query (covers sold/non-active too, and recovers when the feed
      //    load missed the listing); best-effort.
      try { add(await firebaseNative.getMyItems(uid)); } catch (e) {}

      const merged = [...byId.values()].sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
      // Only LATCH on a real result. If everything was empty this pass (token
      // race / offline), leave the latch un-set so a later seededItems update or
      // the next effect run retries instead of permanently giving up.
      if (merged.length === 0) return;
      myListingsHydratedUid.current = uid;
      updateState({ userListings: merged });
      try { localStorage.setItem('swipecity_my_listings_' + uid, JSON.stringify(merged)); } catch (e) {}
    })();
  }, [user?.uid, loadingItems, seededItems, appState.userListings, updateState]);

  // Reset per-account state whenever the previous signed-in account was a REAL
  // account and it differs from the current uid, so a new account never inherits
  // the previous user's listings/saved/chats/interests.
  //
  // This fires on BOTH legs of an account switch performed via sign-out:
  //   - sign-out      (seller1 -> null): prev=seller1, uid=null  -> CLEAR+re-arm
  //   - next sign-in  (null  -> buyer1): prev=null,    uid=buyer1 -> no-op
  // Clearing on the sign-out leg is what fixes the leak: the previous code only
  // cleared on a DIRECT real-uid -> real-uid transition and skipped anything
  // touching null. Because sign-out then sign-in goes seller1 -> null -> buyer1,
  // NEITHER leg cleared, so buyer1 inherited seller1's in-memory listings and
  // re-persisted them under buyer1's key. Clearing on seller1 -> null means the
  // subsequent null -> buyer1 hydration starts from an empty slate and loads
  // only buyer1's own data.
  //
  // Important: a fresh cold launch is undefined/null -> uid (prev is undefined or
  // null), so `prev` is falsy and we DON'T clear — avoiding the earlier race
  // where a clear wiped the just-hydrated My Listings. We still always re-arm
  // the hydration latches on the new uid via the effects below.
  const prevUidRef = React.useRef(undefined);
  useEffect(() => {
    const uid = user?.uid || null;
    if (prevUidRef.current && prevUidRef.current !== uid) {
      // Previous real account left (sign-out or direct switch): clear its
      // in-memory state and re-arm the hydration latches so the next account
      // (or re-sign-in) hydrates fresh from its own sources.
      updateState({ userListings: [], savedItems: [], chats: [], buyerInterests: [], myInterests: [] });
      savedItemsHydrated.current = false;
      myListingsHydratedUid.current = null;
    }
    prevUidRef.current = uid;
  }, [user?.uid, updateState]);

  // ---- Shared (cross-device) interests + chats, via firebaseNative REST ----
  // Both phones read/write the same Firestore docs: an interest is
  // interests/{itemId_buyerUid}; accepting it creates chats/{chatIdFor(...)},
  // whose messages live in chats/{id}/messages. Polling (not listeners) because
  // the REST layer is the only reliable transport in the iOS WebView.
  const myUid = user?.uid || user?.id || null;
  const myDisplayName = user?.displayName || user?.name || user?.username ||
    (user?.email ? user.email.split('@')[0] : 'SwipeCity user');

  const formatMsgTime = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const chatFromDoc = (doc) => ({
    id: doc.id,
    buyer_id: doc.buyer_id,
    buyer_name: doc.buyer_name || 'Buyer',
    seller_id: doc.seller_id,
    seller_name: doc.seller_name || 'Seller',
    item_id: doc.item_id,
    item_title: doc.item_title || '',
    item_image: doc.item_image || '',
    last_message: doc.last_message || 'Chat started — say hi!',
    last_message_at: doc.last_message_at || doc.created_at || 0,
    last_sender_id: doc.last_sender_id || '',
    timestamp: formatMsgTime(doc.last_message_at || doc.created_at),
    messages: []
  });

  const msgFromDoc = (doc) => ({
    id: doc.id,
    sender_id: doc.sender_id,
    text: doc.text || '',
    created_at: doc.created_at || 0,
    timestamp: formatMsgTime(doc.created_at)
  });

  // Load this account's chats for the current mode (seller-side chats in seller
  // mode, buyer-side in buyer mode). Keeps already-loaded messages on the
  // active chat so a refresh never blanks an open conversation.
  // Keep the in-memory profile in step with fields saved via updateUserFields,
  // so a later full-profile save doesn't write back an older copy.
  const syncProfileFields = useCallback((fields) => {
    setUser(prev => (prev ? { ...prev, ...fields } : prev));
    setUserProfile(prev => (prev ? { ...prev, ...fields } : prev));
    try {
      const raw = localStorage.getItem('swipecity_native_user');
      if (raw) localStorage.setItem('swipecity_native_user', JSON.stringify({ ...JSON.parse(raw), ...fields }));
    } catch (e) {}
  }, [setUser, setUserProfile]);

  const blockedUsersRef = React.useRef([]);
  blockedUsersRef.current = user?.blockedUsers || [];

  // The other person in the open chat.
  const chatPartner = (chat) => {
    if (!chat) return { id: '', name: '' };
    const iAmSeller = chat.seller_id === myUid;
    return {
      id: iAmSeller ? chat.buyer_id : chat.seller_id,
      name: (iAmSeller ? chat.buyer_name : chat.seller_name) || (iAmSeller ? 'Buyer' : 'Seller')
    };
  };

  const reportChatUser = async (reason) => {
    const chat = appState.activeChat;
    const partner = chatPartner(chat);
    const res = await firebaseNative.createReport({
      type: 'user',
      reported_user_id: partner.id,
      reported_user_name: partner.name,
      chat_id: chat?.id || '',
      item_id: chat?.item_id || '',
      reason
    });
    if (!res.success) { alert("Your report didn't go through. Please try again."); return false; }
    updateState({ showSafetySheet: false });
    alert(`Thanks. We'll review your report within 24 hours. You can also block ${partner.name}.`);
    return true;
  };

  const blockChatUser = async (reason) => {
    const chat = appState.activeChat;
    const partner = chatPartner(chat);
    if (!partner.id) return;
    if (reason) {
      await firebaseNative.createReport({
        type: 'user', reported_user_id: partner.id, reported_user_name: partner.name,
        chat_id: chat?.id || '', item_id: chat?.item_id || '', reason
      });
    }
    const blockedUsers = [...new Set([...(user?.blockedUsers || []), ...appState.blockedUsers, partner.id])];
    const res = await firebaseNative.updateUserFields({ blockedUsers });
    if (!res.success) { alert("Couldn't block right now. Please try again."); return; }
    syncProfileFields({ blockedUsers });
    setAppState(prev => ({
      ...prev,
      blockedUsers,
      showSafetySheet: false,
      activeChat: null,
      chats: (prev.chats || []).filter(c => c.buyer_id !== partner.id && c.seller_id !== partner.id)
    }));
    alert(`${partner.name} is blocked. You won't see their listings or chats.`);
  };

  const refreshChats = useCallback(async () => {
    if (!myUid) return;
    try {
      const docs = await firebaseNative.loadUserChats(myUid);
      const side = appState.currentMode === 'seller' ? 'seller_id' : 'buyer_id';
      const chats = docs
        .filter(d => d[side] === myUid)
        .map(chatFromDoc)
        .sort((a, b) => (b.last_message_at || 0) - (a.last_message_at || 0));
      setAppState(prev => {
        const blocked = new Set([...(blockedUsersRef.current || []), ...(prev.blockedUsers || [])]);
        const visible = blocked.size ? chats.filter(c => !blocked.has(c.buyer_id) && !blocked.has(c.seller_id)) : chats;
        return { ...prev, chats: visible };
      });
    } catch (e) {
      console.warn('refreshChats failed:', e?.message);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myUid, appState.currentMode]);

  const refreshActiveChatMessages = useCallback(async (chatId) => {
    if (!chatId) return;
    try {
      const msgs = (await firebaseNative.loadChatMessages(chatId)).map(msgFromDoc);
      setAppState(prev => {
        if (!prev.activeChat || prev.activeChat.id !== chatId) return prev;
        // Keep optimistic messages that the server hasn't returned yet.
        const pending = (prev.activeChat.messages || []).filter(m => m.pending);
        return { ...prev, activeChat: { ...prev.activeChat, messages: [...msgs, ...pending] } };
      });
    } catch (e) {
      console.warn('loadChatMessages failed:', e?.message);
    }
  }, []);

  const openChat = useCallback(async (chat) => {
    if (!user?.email) {
      console.log('🔐 Authentication required for messaging');
      updateState({ showAuthModal: true });
      return;
    }
    updateState({ activeChat: { ...chat, messages: chat.messages || [] } });
    refreshActiveChatMessages(chat.id);
  }, [user, updateState, refreshActiveChatMessages]);

  // Seller inbox: pull interests on my listings from Firestore and merge them
  // into buyerInterests (the field names the listing cards already render).
  const refreshIncomingInterests = useCallback(async () => {
    if (!myUid) return;
    try {
      const docs = await firebaseNative.getIncomingInterests(myUid);
      const incoming = docs.map(d => ({
        id: d.id,
        itemId: d.item_id,
        buyerId: d.buyer_id,
        buyerName: d.buyer_name || 'A buyer',
        buyerAvatar: d.buyer_avatar || 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
        sellerId: d.seller_id,
        sellerName: d.seller_name,
        itemTitle: d.item_title,
        itemImage: d.item_image,
        timestamp: d.created_at,
        status: d.status || 'pending',
        remote: true
      }));
      setAppState(prev => {
        const byId = new Map((prev.buyerInterests || []).map(i => [i.id, i]));
        incoming.forEach(i => byId.set(i.id, { ...byId.get(i.id), ...i }));
        return { ...prev, buyerInterests: [...byId.values()] };
      });
    } catch (e) {
      console.warn('refreshIncomingInterests failed:', e?.message);
    }
  }, [myUid]);

  // Poll while signed in: chats + inbox every 20s, and the open chat every 4s.
  // Paused while the app is backgrounded.
  useEffect(() => {
    if (!myUid) return;
    const tick = () => {
      if (document.hidden) return;
      refreshChats();
      refreshIncomingInterests();
    };
    tick();
    const id = setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [myUid, refreshChats, refreshIncomingInterests]);

  const activeChatId = appState.activeChat?.id;
  useEffect(() => {
    if (!activeChatId) return;
    const id = setInterval(() => {
      if (!document.hidden) refreshActiveChatMessages(activeChatId);
    }, 4000);
    return () => clearInterval(id);
  }, [activeChatId, refreshActiveChatMessages]);

  // Auto-hide toasts.
  const toastId = appState.toast?.id;
  useEffect(() => {
    if (!toastId) return;
    const t = setTimeout(() => {
      setAppState(prev => (prev.toast?.id === toastId ? { ...prev, toast: null } : prev));
    }, 2800);
    return () => clearTimeout(t);
  }, [toastId]);

  // Buyer side: my outgoing interests and where each one stands.
  const refreshMyInterests = useCallback(async () => {
    if (!myUid) return;
    try {
      const docs = await firebaseNative.getMyInterests(myUid);
      const mine = docs
        .map(d => ({
          id: d.id,
          itemId: d.item_id,
          itemTitle: d.item_title || 'Item',
          itemImage: d.item_image || '',
          sellerId: d.seller_id,
          sellerName: d.seller_name || 'Seller',
          status: d.status || 'pending',
          created_at: d.created_at || 0
        }))
        .sort((a, b) => b.created_at - a.created_at);
      setAppState(prev => ({ ...prev, myInterests: mine }));
    } catch (e) {
      console.warn('refreshMyInterests failed:', e?.message);
    }
  }, [myUid]);

  useEffect(() => {
    if (!myUid) return;
    const tick = () => { if (!document.hidden) refreshMyInterests(); };
    tick();
    const id = setInterval(tick, 20000);
    return () => clearInterval(id);
  }, [myUid, refreshMyInterests]);

  // Unread tracking: per-device map of chatId -> last time I looked at it.
  const seenKey = myUid ? `swipecity_chat_seen_${myUid}` : null;
  const [chatSeen, setChatSeen] = useState({});
  useEffect(() => {
    if (!seenKey) { setChatSeen({}); return; }
    try { setChatSeen(JSON.parse(localStorage.getItem(seenKey) || '{}')); } catch (e) { setChatSeen({}); }
  }, [seenKey]);
  const markChatSeen = useCallback((chatId) => {
    if (!seenKey || !chatId) return;
    setChatSeen(prev => {
      const next = { ...prev, [chatId]: Date.now() };
      try { localStorage.setItem(seenKey, JSON.stringify(next)); } catch (e) {}
      return next;
    });
  }, [seenKey]);
  // Keep the open chat marked seen as new messages arrive in it.
  const activeChatMsgCount = appState.activeChat?.messages?.length || 0;
  useEffect(() => { if (activeChatId) markChatSeen(activeChatId); }, [activeChatId, activeChatMsgCount, markChatSeen]);

  const isChatUnread = (chat) => !!chat && chat.id !== activeChatId &&
    !!chat.last_sender_id && chat.last_sender_id !== myUid &&
    (chat.last_message_at || 0) > (chatSeen[chat.id] || 0);
  // Badge = chats with news: unread messages, plus (buyer) accepted interests
  // whose chat I haven't opened yet. Counted per chat so one isn't counted twice.
  const newsChatIds = new Set((appState.chats || []).filter(isChatUnread).map(c => c.id));
  if (appState.currentMode === 'buyer') {
    (appState.myInterests || []).forEach(i => {
      const id = firebaseNative.chatIdFor(myUid, i.sellerId, i.itemId);
      if (i.status === 'accepted' && !chatSeen[id] && id !== activeChatId) newsChatIds.add(id);
    });
  }
  const unreadChatCount = newsChatIds.size;
  const pendingIncomingCount = (appState.buyerInterests || [])
    .filter(i => i.remote && i.status === 'pending').length;

  const renderMyInterests = () => {
    if (appState.currentMode !== 'buyer') return null;
    const chatIds = new Set((appState.chats || []).map(c => c.id));
    const visible = (appState.myInterests || []).filter(i =>
      !(i.status === 'accepted' && chatIds.has(firebaseNative.chatIdFor(myUid, i.sellerId, i.itemId))));
    if (visible.length === 0) return null;
    const statusLabel = {
      pending: { text: 'Waiting for seller', color: '#B54708' },
      accepted: { text: 'Accepted · tap to chat', color: '#111111' },
      rejected: { text: 'Seller passed', color: '#6B6B6B' }
    };
    return (
      <div style={{ borderBottom: '6px solid #f3f3f7' }}>
        <div style={{ padding: '12px 20px 6px', fontSize: '13px', fontWeight: 'bold', color: '#111111' }}>
          Your interests
        </div>
        <div style={{ maxHeight: '230px', overflow: 'auto' }}>
          {visible.map(i => {
            const st = statusLabel[i.status] || statusLabel.pending;
            const chatId = firebaseNative.chatIdFor(myUid, i.sellerId, i.itemId);
            const chat = (appState.chats || []).find(c => c.id === chatId);
            const canOpen = i.status === 'accepted';
            return (
              <div
                key={i.id}
                onClick={() => {
                  if (!canOpen) return;
                  openChat(chat || {
                    id: chatId, buyer_id: myUid, seller_id: i.sellerId, seller_name: i.sellerName,
                    item_id: i.itemId, item_title: i.itemTitle, item_image: i.itemImage, messages: []
                  });
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: '12px', padding: '8px 20px',
                  cursor: canOpen ? 'pointer' : 'default', opacity: i.status === 'rejected' ? 0.6 : 1
                }}
              >
                {i.itemImage ? (
                  <img src={i.itemImage} alt={i.itemTitle}
                    style={{ width: '44px', height: '44px', borderRadius: '8px', objectFit: 'cover' }} />
                ) : (
                  <div style={{ width: '44px', height: '44px', borderRadius: '8px', background: '#eee' }} />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#111111', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {i.itemTitle}
                  </div>
                  <div style={{ fontSize: '12px', color: '#6B6B6B' }}>{i.sellerName}</div>
                </div>
                <div style={{ fontSize: '12px', fontWeight: 'bold', color: st.color, textAlign: 'right' }}>
                  {st.text}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Sample chat data
  const sampleChats = [
    {
      id: 'chat1',
      seller_name: 'Sarah Chen',
      item_title: 'Vintage MacBook Pro 2019',
      messages: [
        {
          id: 'msg1',
          sender_id: 'seller456',
          sender_name: 'Sarah Chen',
          text: 'Hi! Thanks for your interest in the MacBook. It\'s in excellent condition!',
          timestamp: '2:30 PM'
        },
        {
          id: 'msg2',
          sender_id: user?.id || 'user123',
          sender_name: 'You',
          text: 'Great! Is it still available? When can I see it?',
          timestamp: '2:35 PM'
        }
      ]
    },
    {
      id: 'chat2',
      seller_name: 'Mike Johnson',
      item_title: 'Gaming Setup - RTX 4080',
      messages: [
        {
          id: 'msg3',
          sender_id: 'seller789',
          sender_name: 'Mike Johnson',
          text: 'Hey! The gaming PC is ready for pickup. Includes monitor and RGB keyboard.',
          timestamp: '1:15 PM'
        }
      ]
    }
  ];

const handlePhoneAuth = useCallback(async () => {
  updateState({ loading: true });
  
  try {
    if (!window.firebase) {
      throw new Error('Authentication service not available. Please refresh the page.');
    }
    
    // Validate phone number
    let phoneNumber = appState.phone.trim();
    if (!phoneNumber) {
      throw new Error('Please enter a phone number');
    }
    
    // Remove any non-digit characters except +
    phoneNumber = phoneNumber.replace(/[^\d+]/g, '');
    
    console.log('Original phone:', appState.phone);
    console.log('Cleaned phone:', phoneNumber);
    
    // Format phone number (add +1 if US number without country code)
    let formattedPhone = phoneNumber;
    if (!formattedPhone.startsWith('+')) {
      if (formattedPhone.length === 10) {
        formattedPhone = '+1' + formattedPhone;
      } else if (formattedPhone.length === 11 && formattedPhone.startsWith('1')) {
        formattedPhone = '+' + formattedPhone;
      } else {
        throw new Error('Please enter a valid phone number (10 digits for US, or include country code)');
      }
    }
    
    console.log('Formatted phone:', formattedPhone);
    
    console.log('📱 Sending verification code to:', formattedPhone);
    
    // Set up reCAPTCHA
    if (!window.recaptchaVerifier) {
      console.log('Setting up reCAPTCHA...');
      
      // Ensure container exists
      const container = document.getElementById('recaptcha-container');
      if (!container) {
        throw new Error('reCAPTCHA container not found. Please refresh the page.');
      }
      
      // Clear any existing content
      container.innerHTML = '';
      
      try {
        window.recaptchaVerifier = new window.firebase.auth.RecaptchaVerifier('recaptcha-container', {
          'size': 'normal',
          'theme': 'light',
          'callback': (response) => {
            console.log('✅ reCAPTCHA solved:', response);
          },
          'expired-callback': () => {
            console.log('⚠️ reCAPTCHA expired');
            // Reset verifier on expiry
            if (window.recaptchaVerifier) {
              window.recaptchaVerifier.clear();
              window.recaptchaVerifier = null;
            }
          },
          'error-callback': (error) => {
            console.error('❌ reCAPTCHA error:', error);
            // Reset verifier on error
            if (window.recaptchaVerifier) {
              window.recaptchaVerifier.clear();
              window.recaptchaVerifier = null;
            }
          }
        });
        
        console.log('✅ reCAPTCHA verifier created');
        
        // Render the reCAPTCHA
        await window.recaptchaVerifier.render();
        console.log('✅ reCAPTCHA rendered');
        
      } catch (recaptchaError) {
        console.error('❌ Failed to create reCAPTCHA:', recaptchaError);
        throw new Error('Failed to initialize security verification. Please refresh the page.');
      }
    }
    
    console.log('🚀 Attempting to send SMS...');
    const confirmationResult = await window.firebase.auth().signInWithPhoneNumber(formattedPhone, window.recaptchaVerifier);
    
    console.log('✅ SMS sent successfully:', confirmationResult);
    
    updateState({
      verificationId: confirmationResult.verificationId,
      showVerificationStep: true,
      loading: false,
      phone: formattedPhone // Update with formatted version
    });
    
    console.log('✅ Verification code sent to', formattedPhone);
    
  } catch (error) {
    console.error('❌ Phone Auth Error:', error);
    console.error('Error code:', error.code);
    console.error('Error message:', error.message);
    
    let errorMessage = 'Failed to send verification code. Please try again.';
    
    switch (error.code) {
      case 'auth/invalid-phone-number':
        errorMessage = 'Invalid phone number. Please enter a valid number with country code (e.g., +1234567890 for US)';
        break;
      case 'auth/too-many-requests':
        errorMessage = 'Too many attempts. Please wait a few minutes and try again.';
        break;
      case 'auth/quota-exceeded':
        errorMessage = 'SMS quota exceeded. Please try again later.';
        break;
      case 'auth/captcha-check-failed':
        errorMessage = 'Security verification failed. Please refresh the page and try again.';
        break;
      case 'auth/missing-phone-number':
        errorMessage = 'Please enter a phone number.';
        break;
      default:
        if (error.message.includes('reCAPTCHA')) {
          errorMessage = 'Security verification failed. Please refresh the page and try again.';
        } else if (error.message.includes('network')) {
          errorMessage = 'Network error. Please check your connection and try again.';
        }
        break;
    }
    
    alert(errorMessage);
    updateState({ loading: false });
    
    // Reset reCAPTCHA on error
    if (window.recaptchaVerifier) {
      try {
        window.recaptchaVerifier.clear();
      } catch (clearError) {
        console.error('Error clearing reCAPTCHA:', clearError);
      }
      window.recaptchaVerifier = null;
    }
  }
}, [appState.phone, updateState]);

const handleVerifyCode = useCallback(async () => {
  updateState({ loading: true });
  
  try {
    if (!appState.verificationId || !appState.verificationCode) {
      throw new Error('Verification code is required');
    }
    
    const credential = window.firebase.auth.PhoneAuthProvider.credential(
      appState.verificationId,
      appState.verificationCode.trim()
    );
    
    const result = await window.firebase.auth().signInWithCredential(credential);
    const firebaseUser = result.user;
    
    console.log('✅ Phone verification successful:', firebaseUser);
    
    const userData = {
      id: firebaseUser.uid,
      phone: firebaseUser.phoneNumber,
      email: firebaseUser.email || '', // Phone auth doesn't provide email
      username: `User${firebaseUser.uid.slice(-6)}`, // Generate username from UID
      avatar_url: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
      bio: '',
      onboardingComplete: false,
      verified: true, // Phone is verified
      created_at: Date.now()
    };
    
    setGlobalUser(userData);
    updateState({ 
      loading: false, 
      // Removed showAuthModal reference
      showVerificationStep: false,
      verificationCode: '',
      verificationId: null
    });
    
  } catch (error) {
    console.error('❌ Verification Error:', error);
    
    let errorMessage = 'Invalid verification code. Please try again.';
    if (error.code === 'auth/invalid-verification-code') {
      errorMessage = 'The verification code is incorrect. Please check and try again.';
    } else if (error.code === 'auth/code-expired') {
      errorMessage = 'The verification code has expired. Please request a new one.';
    }
    
    alert(errorMessage);
    updateState({ loading: false });
  }
}, [appState.verificationId, appState.verificationCode, setGlobalUser, updateState]);

const handleGoogleAuth = useCallback(async () => {
  updateState({ loading: true });
  
  try {
    if (!window.firebase) {
      throw new Error('Authentication service not available. Please refresh the page.');
    }
    
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.addScope('email');
    provider.addScope('profile');
    
    // Enhanced mobile detection
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || 
                     ('ontouchstart' in window) || 
                     (navigator.maxTouchPoints > 0) ||
                     window.DeviceMotionEvent !== undefined;

    // iPhone-specific checks
    const isIPhone = /iPhone/i.test(navigator.userAgent);
    const isStandalone = window.navigator.standalone;
    const isInApp = window !== window.top;

    if (isMobile) {
      console.log('📱 Mobile detected, using redirect authentication...');
      console.log('Device details:', { isIPhone, isStandalone, isInApp, userAgent: navigator.userAgent });
      
      // Special handling for iPhone Safari issues
      if (isIPhone) {
        // Ensure we're not in a nested iframe or app webview
        if (isInApp && !isStandalone) {
          alert('Please open this page in Safari browser for Google sign-in to work properly.');
          updateState({ loading: false });
          return;
        }
        
        // Set custom parameters for iPhone
        provider.setCustomParameters({
          'prompt': 'select_account',
          'hd': '', // Remove domain restriction that might cause issues
        });
      }
      
      // Enhanced mobile redirect with persistence
      localStorage.setItem('authRedirectInitiated', Date.now().toString());
      localStorage.setItem('authRedirectUrl', window.location.href);
      localStorage.setItem('authProvider', 'google');
      
      try {
        // Force a small delay to ensure localStorage is written
        await new Promise(resolve => setTimeout(resolve, 100));
        
        console.log('🚀 Initiating redirect to Google...');
        await window.firebase.auth().signInWithRedirect(provider);
      } catch (redirectError) {
        console.error('❌ Redirect failed:', redirectError);
        alert(`Sign-in redirect failed: ${redirectError.message}`);
        updateState({ loading: false });
        localStorage.removeItem('authRedirectInitiated');
        localStorage.removeItem('authProvider');
      }
      return; // Don't set loading to false here, redirect will handle it
    } else {
      // Desktop: try popup
      try {
        console.log('💻 Desktop detected, attempting popup authentication...');
        const result = await window.firebase.auth().signInWithPopup(provider);
        
        const firebaseUser = result.user;
        
        if (!firebaseUser.email || !SecurityUtils.validateEmail(firebaseUser.email)) {
          throw new Error('Invalid email address received from Google');
        }
        
        const userData = {
          id: firebaseUser.uid,
          email: firebaseUser.email,
          username: SecurityUtils.sanitizeInput(firebaseUser.displayName || firebaseUser.email.split('@')[0]),
          avatar_url: firebaseUser.photoURL || 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
          bio: '',
          onboardingComplete: false,
          verified: firebaseUser.emailVerified,
          created_at: Date.now()
        };
        
        setGlobalUser(userData);
        updateState({ loading: false });
        
      } catch (popupError) {
        console.log('Popup failed, trying redirect...', popupError);
        localStorage.setItem('authRedirectInitiated', Date.now().toString());
        await window.firebase.auth().signInWithRedirect(provider);
        return;
      }
    }
    
  } catch (error) {
    console.error('❌ Auth Error:', error);
    
    let errorMessage = 'Authentication failed. Please try again.';
    if (error.code === 'auth/popup-blocked') {
      errorMessage = 'Please allow popups and try again.';
    } else if (error.code === 'auth/popup-closed-by-user') {
      errorMessage = 'Sign-in was cancelled.';
    } else if (error.code === 'auth/network-request-failed') {
      errorMessage = 'Network error. Please check your connection.';
    } else if (error.code === 'auth/too-many-requests') {
      errorMessage = 'Too many attempts. Please wait a moment and try again.';
    }
    
    alert(errorMessage);
    updateState({ loading: false });
  }
}, [updateState]);

const handleEmailAuth = useCallback(async () => {
    // SECURITY: Validate and sanitize email input
    const sanitizedEmail = SecurityUtils.sanitizeInput(appState.email);
    
    if (!SecurityUtils.validateEmail(sanitizedEmail)) {
      alert('Please enter a valid email address.');
      return;
    }
    
    updateState({ loading: true });
    setTimeout(() => {
      const userData = {
        id: 'user_' + Date.now(),
        email: sanitizedEmail,
        username: SecurityUtils.sanitizeInput(sanitizedEmail.split('@')[0]),
        avatar_url: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
        bio: '',
        onboardingComplete: false,
        verified: false,
        created_at: Date.now()
      };
      setGlobalUser(userData);
      updateState({ loading: false });
    }, 1000);
  }, [appState.email, updateState]);

const addListingPhotos = useCallback(async (fileList, source = 'camera') => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const currentImages = appState.selectedImages || [];
    if (currentImages.length + files.length > 4) {
      alert('Maximum 4 photos allowed');
      return;
    }

    const newImages = [];
    for (const file of files) {
      const rawDataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (event) => resolve(event.target.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      // Downscale library photos (camera photos already arrive downscaled) so
      // listings/saved items stay small enough to persist.
      const dataUrl = await downscaleDataUrl(rawDataUrl, 1200, 0.7);
      if (!(await isPhotoAllowed(dataUrl))) {
        alert(BLOCKED_PHOTO_MESSAGE);
        continue;
      }
      newImages.push({
        file,
        url: dataUrl,
        name: file.name,
        timestamp: Date.now(),
        source
      });
    }

    if (newImages.length > 0) {
      updateState({ selectedImages: [...currentImages, ...newImages] });
    }
  }, [appState.selectedImages, updateState]);

  // "Auto-fill from photo": send the listing photos to the suggestListing Cloud
  // Function (Claude) and pre-fill the form. The seller reviews before posting.
  const autoFillListingFromPhotos = useCallback(async () => {
    const photos = (appState.selectedImages || []).slice(0, 3);
    if (photos.length === 0 || appState.aiFilling) return;
    updateState({ aiFilling: true });
    try {
      // ~800px keeps each photo around 1k tokens while staying recognizable.
      const images = await Promise.all(photos.map(p => downscaleDataUrl(p.url, 800, 0.7)));
      const res = await firebaseNative.callFunction('suggestListing', { images });
      if (!res.success) {
        alert(res.error || "Auto-fill isn't available right now. Please fill it in yourself.");
        return;
      }
      const d = res.result || {};
      if (d.not_sellable_reason) {
        alert(`We can't auto-fill this one: ${d.not_sellable_reason}`);
        return;
      }
      updateState({
        newItemTitle: SecurityUtils.sanitizeInput(d.title || ''),
        newItemDescription: SecurityUtils.sanitizeInput(d.description || ''),
        newItemCondition: d.condition || '',
        newItemCategory: d.category || '',
        newItemPrice: d.price_suggested ? String(d.price_suggested) : '',
        aiPriceHint: (d.price_low && d.price_high) ? `Similar items usually sell for $${d.price_low}–$${d.price_high}` : ''
      });
    } catch (err) {
      console.warn('autoFillListingFromPhotos failed:', err?.message);
      alert("Auto-fill isn't available right now. Please fill it in yourself.");
    } finally {
      updateState({ aiFilling: false });
    }
  }, [appState.selectedImages, appState.aiFilling, updateState]);

  // Take a photo with the native camera via the Capacitor Camera plugin.
  // We do NOT use an <input type="file" capture> here: on iOS the live camera
  // puts the WKWebView under memory pressure and the view is reloaded when the
  // camera closes, wiping the in-progress listing (and previously trapping the
  // user in onboarding). The plugin opens the camera natively without evicting
  // the web view, so the photo returns cleanly into the form.
  // `target` is 'add' (new listing) or 'edit' (edit-listing modal).
  const captureListingPhotoWithCamera = useCallback(async (target = 'add') => {
    const stateKey = target === 'edit' ? 'editImages' : 'selectedImages';
    const currentImages = appState[stateKey] || [];
    if (currentImages.length >= 4) {
      alert('Maximum 4 photos allowed');
      return;
    }

    let dataUrl;
    try {
      const photo = await CapacitorCamera.getPhoto({
        quality: 70,
        // Downscale listing photos too — kept larger than avatars since they
        // fill a card, but bounded so the data URL doesn't bloat memory.
        width: 1200,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Camera,
        saveToGallery: false
      });
      dataUrl = photo?.dataUrl;
    } catch (err) {
      // getPhoto rejects when the user cancels or denies permission — both are
      // benign here; just abort without attaching a photo.
      const msg = err?.message || '';
      if (msg && !/cancel/i.test(msg)) {
        console.error('Camera capture failed:', err);
      }
      return;
    }
    if (!dataUrl) return;
    if (!(await isPhotoAllowed(dataUrl))) { alert(BLOCKED_PHOTO_MESSAGE); return; }

    const newImage = {
      file: null,
      url: dataUrl,
      name: `camera_${Date.now()}.jpg`,
      timestamp: Date.now(),
      source: 'camera'
    };
    updateState({ [stateKey]: [...currentImages, newImage] });
  }, [appState.selectedImages, appState.editImages, updateState]);

  // Set the profile photo via the native Camera plugin. Same reasoning as the
  // listing camera: the old <input type="file" capture="user"> reloaded the
  // WKWebView on iOS when the camera closed, which bounced the user into the
  // onboarding survey. CameraSource.Prompt lets the user pick Camera or Photo
  // Library natively without evicting the web view.
  const chooseProfilePhoto = useCallback(async () => {
    if (!user) return;

    let dataUrl;
    try {
      const photo = await CapacitorCamera.getPhoto({
        quality: 60,
        // Downscale: a profile avatar renders at 120px, so a big image just
        // bloats memory and (as a data URL) overflows the ~5MB localStorage
        // quota. 600px keeps it sharp while staying small.
        width: 600,
        height: 600,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Prompt,
        direction: CameraDirection.Front,
        saveToGallery: false
      });
      dataUrl = photo?.dataUrl;
    } catch (err) {
      const msg = err?.message || '';
      if (msg && !/cancel/i.test(msg)) {
        console.error('Profile photo capture failed:', err);
      }
      return;
    }
    if (!dataUrl) return;
    if (!(await isPhotoAllowed(dataUrl))) { alert(BLOCKED_PHOTO_MESSAGE); return; }

    // Upload to Firebase Storage and keep only the (tiny) URL. Storing the
    // base64 photo in the user object overflowed localStorage and crashed the
    // app on relaunch. Falls back to the data URL if the upload fails.
    let finalUrl = dataUrl;
    try {
      const res = await firebaseNative.uploadDataUrl(`profile-photos/${user.uid}/${Date.now()}.jpg`, dataUrl);
      if (res && res.success && res.url) finalUrl = res.url;
    } catch (e) {
      console.warn('Profile photo upload failed; keeping local image:', e?.message);
    }

    const currentUser = safeParseLocal('swipecity_demo_user');
    const updatedUser = {
      ...currentUser,
      ...user,
      photoURL: finalUrl,
      avatar_url: finalUrl,
      onboardingComplete: true,
      photoUpdatedAt: Date.now()
    };

    // Update the UI FIRST so the avatar shows immediately — this must not be
    // blocked by a localStorage write (which can throw QuotaExceededError on a
    // large photo and would otherwise abort before the photo ever displayed).
    setUser(() => ({ ...updatedUser }));
    setUserProfile(() => ({ ...updatedUser }));
    setGlobalUser(() => ({ ...updatedUser }));
    updateState({
      uploadingPhoto: false,
      photoUploadMessage: 'Photo saved!',
      lastPhotoUpdate: Date.now(),
      forcePhotoRefresh: Math.random()
    });
    setTimeout(() => updateState({ photoUploadMessage: null }), 2000);

    // Then persist locally, best-effort. Only the two keys the app actually
    // restores from (native_user for session restore, user for useAuthState) —
    // writing the photo data URL into more keys than that just multiplies
    // storage pressure and risks blowing the ~5MB quota. Quota errors here
    // don't affect display (state was already set above).
    const serialized = JSON.stringify(updatedUser);
    try { localStorage.setItem('swipecity_native_user', serialized); } catch (e) { /* over quota; in-session only */ }
    try { localStorage.setItem('swipecity_user', serialized); } catch (e) { /* over quota; in-session only */ }
    // Sync the (tiny) photo URL to the Firestore profile so it survives reinstall
    // and shows on other devices. Best-effort; only safe now that it's a URL.
    if (finalUrl && finalUrl.startsWith('http')) {
      try { firebaseNative.updateUserProfile(user.uid, { photoURL: finalUrl, avatar_url: finalUrl }); } catch (e) { /* best-effort */ }
    }
  }, [user, updateState, setUser, setUserProfile]);

const handleSaveForLater = useCallback(() => {
    console.log('💾 Save for Later clicked');
    console.log('💾 currentItem:', currentItem?.title);
    
    const now = Date.now();
    
    // SECURITY: Enhanced rate limiting
    if (!SecurityUtils.checkRateLimit(appState.lastActionTime, appState.actionCooldown)) {
      console.log('🚫 Rate limit exceeded for save action');
      return;
    }
    
    if (!currentItem) {
      console.log('🚫 No current item');
      return;
    }
    
    // Check if item is already saved
    const isAlreadySaved = appState.savedItems.some(item => item.id === currentItem.id);
    if (isAlreadySaved) {
      console.log('⚠️ Item already saved');
      alert('This item is already in your saved items!');
      return;
    }
    
    // SECURITY: Validate daily save limit
    if (appState.dailySaveCount >= appState.maxDailySaves) {
      console.log('🚫 Daily save limit reached');
      updateState({ showLimitModal: true, limitModalType: 'saves' });
      return;
    }
    
    // Add to saved items
    const newSavedItems = [...appState.savedItems, { ...currentItem, savedAt: Date.now() }];
    const nextIndex = appState.currentItemIndex + 1; // past the end shows "You've seen everything nearby"
    
    updateState({
      savedItems: newSavedItems,
      dailySaveCount: appState.dailySaveCount + 1,
      currentItemIndex: nextIndex,
      lastActionTime: now,
      canUndo: false
    });

    // Persist to the user's Firebase profile (and localStorage) so saved items
    // survive relaunch and sync — previously this was React-state-only and lost
    // on every restart. saveItemToProfile is the AuthContext.saveItem helper.
    if (user && saveItemToProfile) {
      saveItemToProfile({ ...currentItem, savedAt: now });
    }

    console.log(`✅ Saved ${currentItem.title} for later (${appState.dailySaveCount + 1}/${appState.maxDailySaves} today)`);
}, [currentItem, appState.savedItems, appState.dailySaveCount, appState.maxDailySaves, appState.lastActionTime, appState.actionCooldown, appState.currentItemIndex, items.length, updateState, user, saveItemToProfile]);

const showSwipeTutorial = useCallback(() => {
  updateState({ showSwipeTutorial: true });
}, [updateState]);

const hideSwipeTutorial = useCallback(() => {
  updateState({ showSwipeTutorial: false, hasSeenTutorial: true, hasSeenBuyModeTutorial: true });
  localStorage.setItem('swipecity_tutorial_completed', 'true');
  localStorage.setItem('swipecity_buy_tutorial_completed', 'true');
}, [updateState]);

const resetTutorial = useCallback(() => {
  localStorage.removeItem('swipecity_tutorial_completed');
  localStorage.removeItem('swipecity_buy_tutorial_completed');
  updateState({ hasSeenTutorial: false, showSwipeTutorial: false, hasSeenBuyModeTutorial: false });
  console.log('Tutorial reset - will show on next app load');
}, [updateState]);

const showToast = useCallback((message) => {
  updateState({ toast: { message, id: Date.now() } });
}, [updateState]);

// `quiet` (swipe right): no modal, just a toast, so swiping keeps flowing.
const handleExpressInterest = useCallback((item, { quiet = false } = {}) => {
  console.log('🎯 Expressing interest in:', item.title);

  if (isSampleItem(item)) {
    showToast('This is a sample listing, so nothing was sent. Real listings go straight to the seller.');
    return;
  }

  // Firebase uids are 28 chars; demo/mock listings use ids like 'seller1' and
  // have no real seller to notify.
  const hasRealSeller = typeof item.seller_id === 'string' && item.seller_id.length >= 20;

  const newInterest = {
    id: myUid ? `${item.id}_${myUid}` : `interest_${Date.now()}`,
    itemId: item.id,
    buyerId: myUid,
    buyerName: myDisplayName,
    buyerAvatar: user?.photoURL || user?.avatar_url || 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
    sellerId: item.seller_id,
    sellerName: item.seller_name,
    itemTitle: item.title,
    itemImage: item.image_url,
    timestamp: Date.now(),
    status: 'pending'
  };

  // Same-session UI (dedupe: one interest per item per buyer).
  updateState({
    buyerInterests: [...appState.buyerInterests.filter(i => i.id !== newInterest.id), newInterest],
    ...(quiet ? {} : { showInterestConfirmation: true, interestedItem: item })
  });
  if (quiet) showToast(`Interest sent to ${item.seller_name || 'the seller'}`);

  // Send it to the seller's inbox (shared Firestore, works across devices).
  if (hasRealSeller && myUid && item.seller_id !== myUid) {
    firebaseNative.createInterest(newInterest).then(res => {
      if (!res?.success) console.warn('createInterest failed:', res?.error);
      else setAppState(prev => ({
        ...prev,
        myInterests: [
          {
            id: res.interest.id, itemId: item.id, itemTitle: item.title || 'Item',
            itemImage: item.image_url || '', sellerId: item.seller_id,
            sellerName: item.seller_name || 'Seller', status: 'pending', created_at: Date.now()
          },
          ...(prev.myInterests || []).filter(i => i.id !== res.interest.id)
        ]
      }));
    }).catch(err => console.warn('createInterest failed:', err?.message));
  }

  console.log(`✅ Interest submitted for ${item.title} - awaiting seller approval`);
}, [user, myUid, myDisplayName, appState.buyerInterests, updateState, showToast]);

const closeInterestConfirmation = useCallback(() => {
  updateState({ showInterestConfirmation: false, interestedItem: null });
}, [updateState]);

const handleSwipe = useCallback((direction) => {
    console.log('➡️ Swiping:', direction);
    console.log('🔍 DEBUG: Current item index:', appState.currentItemIndex);
    console.log('🔍 DEBUG: Items length:', items.length);
    console.log('🔍 DEBUG: User UID:', user?.uid);
    
    // Check authentication for right swipe (like)
    if (direction === 'right' && !isAuthenticated) {
      console.log('🔐 Authentication required for liking items');
      updateState({ showAuthModal: true });
      return;
    }
    
    // LEARNING: Track swipe preferences for algorithm improvement
    const currentItem = items[appState.currentItemIndex];
    if (currentItem && user?.uid) {
      const categoryIndex = normalizeCategory(currentItem.category) || 'other';
      
      // Get existing swipe data from localStorage
      const swipeDataKey = `swipecity_swipe_learning_${user.uid}`;
      let swipeData = {};
      try {
        const existing = localStorage.getItem(swipeDataKey);
        swipeData = existing ? JSON.parse(existing) : {};
      } catch (e) {
        console.log('Error parsing swipe data:', e);
        swipeData = {};
      }
      
      // Initialize category data if not exists
      if (!swipeData[categoryIndex]) {
        swipeData[categoryIndex] = { likes: 0, passes: 0, total: 0 };
      }
      
      // Update swipe counts
      swipeData[categoryIndex].total += 1;
      if (direction === 'right') {
        swipeData[categoryIndex].likes += 1;
        console.log(`🤖 Learning: User likes ${currentItem.category} (${swipeData[categoryIndex].likes}/${swipeData[categoryIndex].total})`);
      } else {
        swipeData[categoryIndex].passes += 1;
        console.log(`🤖 Learning: User passed on ${currentItem.category} (${swipeData[categoryIndex].passes}/${swipeData[categoryIndex].total})`);
      }
      
      // Save updated swipe data
      try {
        localStorage.setItem(swipeDataKey, JSON.stringify(swipeData));
      } catch (e) {
        console.error('Error saving swipe data:', e);
      }
    }
    
    // Show animation feedback
    setShowSwipeFeedback(direction === 'right' ? 'like' : 'pass');
    setTimeout(() => setShowSwipeFeedback(null), 800);
    
    // NO MATCH ANIMATION - This is a marketplace, not a dating app!
    // Buyers express interest, sellers approve later
    
    const nextIndex = appState.currentItemIndex + 1; // past the end shows "You've seen everything nearby"
    
    updateState({
      currentItemIndex: nextIndex,
      lastPassedItem: direction === 'left' ? currentItem : null,
      canUndo: direction === 'left'
    });

    // Swipe right = "I'm interested": goes to the seller's inbox (the tutorial
    // promises this; previously a right swipe only animated).
    if (direction === 'right' && currentItem) {
      handleExpressInterest(currentItem, { quiet: true });
    }

    console.log(`✅ Swipe ${direction} recorded`);
}, [appState.currentItemIndex, items, currentItem, updateState, user, handleExpressInterest]);  const handleUndo = useCallback(() => {
    if (appState.canUndo && appState.lastPassedItem) {
      // Go back to the passed item
      const lastItemIndex = items.findIndex(item => item.id === appState.lastPassedItem.id);
      if (lastItemIndex !== -1) {
        updateState({
          currentItemIndex: lastItemIndex,
          canUndo: false,
          lastPassedItem: null
        });
        console.log('↶ Undoing pass on:', appState.lastPassedItem.title);
      }
    }
}, [appState.canUndo, appState.lastPassedItem, items, updateState]);

const handleEditListing = useCallback((listing) => {
  updateState({
    showEditModal: true,
    editingListing: listing,
    editTitle: listing.title,
    editPrice: listing.price.toString(),
    editDescription: listing.description || '',
    editCondition: listing.condition,
    editImages: listing.images || []
  });
}, [updateState]);

const handleMarkSold = useCallback(async () => {
  const listing = appState.editingListing;
  if (!listing || appState.editSaving) return;
  if (!window.confirm(`Mark "${listing.title}" as sold? It will leave the buyer feed.`)) return;
  updateState({ editSaving: true });
  const fields = { status: 'sold', sold_at: Date.now() };
  const res = await firebaseNative.updateItem(listing.id, fields);
  if (!res.success) {
    updateState({ editSaving: false });
    alert("Couldn't mark it sold. Please check your connection and try again.");
    return;
  }
  setAppState(prev => ({
    ...prev,
    userListings: prev.userListings.map(l => l.id === listing.id ? { ...l, ...fields } : l),
    editSaving: false,
    showEditModal: false,
    editingListing: null,
    editTitle: '', editPrice: '', editDescription: '', editCondition: '', editImages: []
  }));
  alert('Marked as sold. Nice work!');
}, [appState.editingListing, appState.editSaving, updateState]);

const handleUpdateListing = useCallback(async () => {
  if (appState.editSaving) return;
  if (!appState.editTitle || !appState.editPrice || !appState.editCondition) {
    alert('Please fill in all required fields');
    return;
  }
  const price = parseFloat(appState.editPrice);
  if (!(price > 0)) {
    alert('Please enter a price above $0');
    return;
  }
  if (!appState.editImages || appState.editImages.length === 0) {
    alert('Please add at least one photo');
    return;
  }

  const listing = appState.editingListing;
  updateState({ editSaving: true });

  // Upload any newly added photos; already-hosted ones pass straight through.
  const images = [];
  for (let i = 0; i < appState.editImages.length; i++) {
    const img = appState.editImages[i];
    const src = typeof img === 'string' ? img : img?.url;
    const res = await firebaseNative.uploadDataUrl(`item-photos/${myUid}/${listing.id}/${i}_${Date.now()}.jpg`, src);
    if (!res?.success || !res.url) {
      updateState({ editSaving: false });
      alert("Your photos didn't upload, so nothing was changed. Please try again.");
      return;
    }
    images.push({ url: res.url, name: (typeof img === 'object' && img?.name) || `photo_${i}.jpg` });
  }

  const fields = {
    title: SecurityUtils.sanitizeInputFinal(appState.editTitle),
    price,
    description: SecurityUtils.sanitizeInputFinal(appState.editDescription),
    condition: appState.editCondition,
    images,
    image_url: images[0].url,
    updated_at: Date.now()
  };

  const res = await firebaseNative.updateItem(listing.id, fields);
  if (!res.success) {
    updateState({ editSaving: false });
    alert("Your changes didn't save. Please check your connection and try again.");
    return;
  }

  const updatedListing = { ...listing, ...fields };
  setAppState(prev => ({
    ...prev,
    userListings: prev.userListings.map(l => l.id === listing.id ? updatedListing : l),
    editSaving: false,
    showEditModal: false,
    editingListing: null,
    editTitle: '',
    editPrice: '',
    editDescription: '',
    editCondition: '',
    editImages: []
  }));

  alert('Listing updated. Buyers will see the changes.');
}, [appState.editingListing, appState.editTitle, appState.editPrice, appState.editDescription, appState.editCondition, appState.editImages, appState.editSaving, myUid, updateState]);

const handleDeleteListing = useCallback(async () => {
  if (window.confirm('Are you sure you want to delete this listing? This action cannot be undone.')) {
    const deletedId = appState.editingListing.id;

    // 1) Delete from Firestore so it doesn't reappear on relaunch. Best-effort:
    //    if the backend write fails we still remove it locally, but surface the
    //    error so the user knows it might come back.
    let backendError = null;
    try {
      const res = await firebaseNative.deleteItem(deletedId);
      if (!res || !res.success) backendError = res?.error || 'unknown error';
    } catch (err) {
      backendError = err?.message || 'unknown error';
    }

    // 2) Remove from My Listings state.
    const updatedListings = (appState.userListings || []).filter(listing =>
      listing.id !== deletedId
    );

    // 3) Remove from the buyer feed so it disappears immediately.
    setSeededItems(prev => (prev || []).filter(i => i.id !== deletedId));

    updateState({
      userListings: updatedListings,
      showEditModal: false,
      editingListing: null,
      editTitle: '',
      editPrice: '',
      editDescription: '',
      editCondition: '',
      editImages: []
    });

    // 4) Update the persisted per-user copy so it stays gone after relaunch.
    if (user?.uid) {
      try {
        localStorage.setItem('swipecity_my_listings_' + user.uid, JSON.stringify(updatedListings));
      } catch (e) {
        console.warn('[storage] could not persist my listings after delete:', e?.message);
      }
    }

    if (backendError) {
      alert('Listing removed from your device, but the server delete failed (' + backendError + '). It may reappear after relaunch.');
    } else {
      alert('Listing deleted successfully');
    }
  }
}, [appState.editingListing, appState.userListings, updateState, user]);

// Seller accepts a buyer's interest: mark it accepted in Firestore and create
// the shared chat both phones compute the same id for.
const handleApproveInterest = useCallback(async (interest) => {
  const sellerId = myUid;
  if (!sellerId || !interest.buyerId) {
    alert('Please sign in again to accept this buyer.');
    return;
  }
  const chatId = firebaseNative.chatIdFor(interest.buyerId, sellerId, interest.itemId);

  if (interest.remote) {
    const res = await firebaseNative.updateInterestStatus(interest.id, 'accepted');
    if (!res?.success) {
      console.warn('updateInterestStatus failed:', res?.error);
      alert("Couldn't accept right now. Check your connection and try again.");
      return;
    }
  }

  const created = await firebaseNative.createChatDoc(chatId, [interest.buyerId, sellerId], {
    item_id: interest.itemId,
    item_title: interest.itemTitle,
    item_image: interest.itemImage,
    buyer_id: interest.buyerId,
    buyer_name: interest.buyerName,
    seller_id: sellerId,
    seller_name: myDisplayName
  });
  if (!created?.success) {
    console.warn('createChatDoc failed:', created?.error);
    alert("Accepted, but the chat couldn't be opened. Try again in a moment.");
  }

  const newChat = created?.chat ? chatFromDoc(created.chat) : {
    id: chatId,
    buyer_id: interest.buyerId,
    buyer_name: interest.buyerName,
    seller_id: sellerId,
    seller_name: myDisplayName,
    item_id: interest.itemId,
    item_title: interest.itemTitle,
    item_image: interest.itemImage,
    last_message: 'Chat started — say hi!',
    timestamp: '',
    messages: []
  };

  updateState({
    buyerInterests: appState.buyerInterests.map(i =>
      i.id === interest.id ? { ...i, status: 'accepted' } : i
    ),
    chats: [newChat, ...appState.chats.filter(c => c.id !== newChat.id)],
    activeChat: newChat,
    showChats: true,
    currentView: 'home'
  });
  refreshActiveChatMessages(chatId);

  console.log(`✅ Accepted interest from ${interest.buyerName} for ${interest.itemTitle} - opening chat`);
}, [myUid, myDisplayName, appState.buyerInterests, appState.chats, updateState, refreshActiveChatMessages]);

const handleRejectInterest = useCallback(async (interest) => {
  if (!window.confirm(`Decline ${interest.buyerName}'s interest in ${interest.itemTitle}?`)) return;
  if (interest.remote) {
    const res = await firebaseNative.updateInterestStatus(interest.id, 'rejected');
    if (!res?.success) {
      console.warn('updateInterestStatus failed:', res?.error);
      alert("Couldn't decline right now. Check your connection and try again.");
      return;
    }
  }
  updateState({
    buyerInterests: appState.buyerInterests.map(i =>
      i.id === interest.id ? { ...i, status: 'rejected' } : i
    )
  });
  console.log(`❌ Rejected interest from ${interest.buyerName} for ${interest.itemTitle}`);
}, [appState.buyerInterests, updateState]);

const openSettings = useCallback(() => {
  // Use a timeout to ensure the latest user state is available
  setTimeout(() => {
    const currentUser = globalUser || user;
    console.log('Loading settings for user:', currentUser);
    
    updateState({
      showSettings: true,
      showProfile: false, // Close profile panel when opening settings
      settingsCategories: currentUser?.preferences?.categories || [],
      settingsPriceRange: currentUser?.preferences?.priceRange !== undefined ? currentUser?.preferences?.priceRange : 0,
      settingsLocationRadius: currentUser?.preferences?.locationRadius || 10,
      settingsShoppingStyle: currentUser?.preferences?.shoppingStyle !== undefined ? currentUser?.preferences?.shoppingStyle : 0
    });
  }, 100);
}, [user?.preferences, updateState]);

const saveSettings = useCallback(() => {
  console.log('Saving settings:', {
    categories: appState.settingsCategories,
    priceRange: appState.settingsPriceRange,
    locationRadius: appState.settingsLocationRadius,
    shoppingStyle: appState.settingsShoppingStyle
  });
  
  // Update user preferences
  const updatedUser = {
    ...user,
    preferences: {
      ...user.preferences,
      categories: appState.settingsCategories,
      priceRange: appState.settingsPriceRange,
      locationRadius: appState.settingsLocationRadius,
      shoppingStyle: appState.settingsShoppingStyle
    }
  };
  
  console.log('Updated user object:', updatedUser);
  setGlobalUser(updatedUser);
  console.log('After setGlobalUser, checking user state:', user);
  updateState({ showSettings: false });
  alert('Settings saved! Your recommendations will update accordingly.');
}, [user, appState.settingsCategories, appState.settingsPriceRange, appState.settingsLocationRadius, appState.settingsShoppingStyle, updateState]);

// ✅ FIXED VERSION (what it should be)
const handleDragStart = useCallback((clientX, clientY) => {
  updateState({ isDragging: true, startPos: { x: clientX, y: clientY } });
}, [updateState]);

  const handleDragMove = useCallback((clientX, clientY) => {
    if (!appState.isDragging || !appState.startPos) return;
    const deltaX = clientX - appState.startPos.x;
    const deltaY = clientY - appState.startPos.y;
    updateState({ dragOffset: { x: deltaX, y: deltaY } });
  }, [appState.isDragging, appState.startPos, updateState]);

const handleDragEnd = useCallback(() => {
    console.log('🐛 handleDragEnd called');
    console.log('🐛 isDragging:', appState.isDragging);
    console.log('🐛 dragOffset:', appState.dragOffset);
    
    if (!appState.isDragging) {
      console.log('🐛 Not dragging, returning early');
      return;
    }
    
    const threshold = 50;
    console.log('🐛 Threshold check:', Math.abs(appState.dragOffset.x), 'vs', threshold);
    
    if (Math.abs(appState.dragOffset.x) > threshold) {
      const direction = appState.dragOffset.x > 0 ? 'right' : 'left';
      console.log('🐛 Triggering swipe:', direction);
      
      // IMPORTANT: Set isDragging to false FIRST to prevent multiple calls
      updateState({ isDragging: false, dragOffset: { x: 0, y: 0 }, startPos: null });
      
      // THEN trigger the swipe
      handleSwipe(direction);
    } else {
      console.log('🐛 Drag not far enough');
      updateState({ isDragging: false, dragOffset: { x: 0, y: 0 }, startPos: null });
    }
  }, [appState.isDragging, appState.dragOffset, handleSwipe, updateState]);
    
  const toggleCategory = useCallback((index) => {
    // SECURITY: Validate category index
    if (index < 0 || index >= categories.length) {
      console.warn('Invalid category index:', index);
      return;
    }
    
    const newCategories = appState.selectedCategories.includes(index)
      ? appState.selectedCategories.filter(c => c !== index)
      : [...appState.selectedCategories, index];
    updateState({ selectedCategories: newCategories });
  }, [appState.selectedCategories, updateState, categories.length]);

  const completeOnboarding = useCallback(async () => {
    if (user) {
      const preferences = {
        categories: appState.selectedCategories,
        priceRange: appState.priceRange,
        shoppingStyle: appState.shoppingStyle,
        onboardingComplete: true
      };
      
      try {
        // Save to Firebase
        await savePreferences(preferences);
        
        // Update local state
        const updatedUser = {
          ...user,
          onboardingComplete: true,
          preferences
        };
        setGlobalUser(updatedUser);
        console.log('✅ Onboarding completed and saved!', updatedUser);
      } catch (error) {
        console.error('Failed to save onboarding:', error);
        // Still update local state as fallback
        const updatedUser = {
          ...user,
          onboardingComplete: true,
          preferences
        };
        setGlobalUser(updatedUser);
      }
    }
  }, [user, appState.selectedCategories, appState.priceRange, appState.shoppingStyle, savePreferences]);

  // Removed auth modal state management - using Firebase AuthModal directly

  // Check if user has seen tutorial and show it on first launch
  useEffect(() => {
    const hasSeenTutorial = localStorage.getItem('swipecity_tutorial_completed');
    const hasSeenBuyModeTutorial = localStorage.getItem('swipecity_buy_tutorial_completed');
    
    // Only show tutorial if user is authenticated and hasn't seen it before
    if (isAuthenticated && !hasSeenTutorial && !appState.hasSeenTutorial && !appState.showSwipeTutorial) {
      console.log('First time user - showing tutorial');
      updateState({ showSwipeTutorial: true });
    } else if (hasSeenTutorial && !appState.hasSeenTutorial) {
      // Mark as seen if it's stored in localStorage
      updateState({ 
        hasSeenTutorial: true,
        hasSeenBuyModeTutorial: hasSeenBuyModeTutorial ? true : false
      });
    }
  }, [isAuthenticated, appState.hasSeenTutorial, appState.showSwipeTutorial, updateState]);

  // If the user signs out while on an account-only screen (Profile or Chats),
  // close it and return to the browse feed — otherwise they're left on a
  // signed-out profile (with "Delete Account") or someone's chat threads.
  useEffect(() => {
    if (!isAuthenticated && (appState.showProfile || appState.showChats || appState.activeChat)) {
      updateState({ showProfile: false, showChats: false, activeChat: null, currentView: 'swipe' });
    }
  }, [isAuthenticated, appState.showProfile, appState.showChats, appState.activeChat, updateState]);

  // When the buyer changes which cities they shop in, restart the feed from the
  // top so they don't land mid-list on an empty "you've seen everything" state.
  useEffect(() => {
    updateState({ currentItemIndex: 0 });
  }, [appState.selectedCities, updateState]);

  // Apply the buyer's saved city selection to the feed whenever the user loads,
  // so their choice is honored on launch (not only after opening Settings).
  useEffect(() => {
    if (user?.preferences?.cities) {
      updateState({ selectedCities: user.preferences.cities });
    }
  }, [user?.preferences?.cities, updateState]);

  // Load user preferences when user changes or settings modal opens
  useEffect(() => {
    if (user && user.preferences && appState.showSettings) {
      updateState({
        searchKeywords: user.preferences.searchKeywords || appState.searchKeywords,
        minPrice: user.preferences.minPrice || appState.minPrice,
        maxPrice: user.preferences.maxPrice || appState.maxPrice,
        selectedCities: user.preferences.cities || appState.selectedCities,
        conditionPreference: user.preferences.conditionPreference || appState.conditionPreference,
        wantDealAlerts: user.preferences.wantDealAlerts !== undefined ? user.preferences.wantDealAlerts : appState.wantDealAlerts
      });
    }
  }, [user, appState.showSettings]);

// Enhanced redirect handling for mobile
useEffect(() => {
  const handleRedirectResult = async () => {
    if (!window.firebase || typeof window.firebase.auth !== 'function') {
      console.log('Firebase auth not available for redirect result');
      return;
    }
    
    try {
      console.log('🔄 Checking for redirect result...');
      
      // Add delay for mobile browsers to fully load
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      const redirectResult = await window.firebase.auth().getRedirectResult();
      
      if (redirectResult && redirectResult.user) {
        console.log('✅ Mobile redirect auth success:', redirectResult.user);
        
        const firebaseUser = redirectResult.user;
        
        if (!firebaseUser.email || !SecurityUtils.validateEmail(firebaseUser.email)) {
          throw new Error('Invalid email address received from Google');
        }
        
        const userData = {
          id: firebaseUser.uid,
          email: firebaseUser.email,
          username: SecurityUtils.sanitizeInput(firebaseUser.displayName || firebaseUser.email.split('@')[0]),
          avatar_url: firebaseUser.photoURL || 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
          bio: '',
          onboardingComplete: false,
          verified: firebaseUser.emailVerified,
          created_at: Date.now()
        };
        
        setGlobalUser(userData);
        updateState({ loading: false });
        
        // Clear any stored redirect flags
        localStorage.removeItem('authRedirectInitiated');
        localStorage.removeItem('authRedirectUrl');
        
        console.log('✅ Mobile auth completed successfully');
        console.log('User data set:', userData);
        console.log('Should trigger onboarding for user:', userData.onboardingComplete === false);
        
      } else {
        // Check if we're returning from a redirect attempt
        const redirectInitiated = localStorage.getItem('authRedirectInitiated');
        const redirectUrl = localStorage.getItem('authRedirectUrl');
        const authProvider = localStorage.getItem('authProvider');
        
        if (redirectInitiated) {
          const timeSinceInitiated = Date.now() - parseInt(redirectInitiated);
          console.log('🔄 Redirect was initiated but no result found', { 
            timeSinceInitiated, 
            redirectUrl, 
            authProvider,
            currentUrl: window.location.href 
          });
          
          // On mobile, give more time for redirect to process
          const isMobileDevice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
          const timeoutThreshold = isMobileDevice ? 15000 : 5000; // 15 seconds for mobile, 5 for desktop
          
          if (timeSinceInitiated > timeoutThreshold) {
            console.log('❌ Redirect timeout - clearing flags');
            localStorage.removeItem('authRedirectInitiated');
            localStorage.removeItem('authRedirectUrl');
            localStorage.removeItem('authProvider');
            updateState({ loading: false });
            
            // Show user-friendly message for mobile users
            if (isMobileDevice) {
              alert('Sign-in was interrupted. Please try again and make sure to complete the Google sign-in process in the browser tab that opens.');
            }
          } else {
            // Still within timeout window, keep checking
            console.log(`⏳ Still waiting for redirect result... (${Math.round(timeSinceInitiated/1000)}s elapsed)`);
          }
        }
      }
    } catch (error) {
      console.error('❌ Mobile redirect auth error:', error);
      localStorage.removeItem('authRedirectInitiated');
      updateState({ loading: false });
    }
  };
  
  // Run immediately and also on page focus (for mobile)
  handleRedirectResult();
  
  // Add multiple event listeners for mobile redirect handling
  const handleVisibilityChange = () => {
    if (!document.hidden && localStorage.getItem('authRedirectInitiated')) {
      console.log('📱 Page became visible, checking redirect result again...');
      setTimeout(handleRedirectResult, 500);
    }
  };
  
  const handlePageShow = () => {
    if (localStorage.getItem('authRedirectInitiated')) {
      console.log('📱 Page show event, checking redirect result...');
      setTimeout(handleRedirectResult, 500);
    }
  };
  
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pageshow', handlePageShow);
  window.addEventListener('load', handlePageShow);
  
  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pageshow', handlePageShow);
    window.removeEventListener('load', handlePageShow);
  };
}, [updateState]);

// Additional mobile redirect handling
useEffect(() => {
  // Check for auth state changes (more reliable on mobile).
  // Guard on window.firebase.auth being a FUNCTION, not just window.firebase:
  // the compat SDK loads in two scripts (app-compat then auth-compat), and on
  // relaunch there's a window where window.firebase exists but .auth doesn't yet.
  // Calling window.firebase.auth() then threw "is not a function" -> ErrorBoundary
  // crash on launch. Native iOS uses firebaseNative (REST) anyway, so skipping
  // this when the compat auth SDK isn't ready is harmless.
  if (window.firebase && typeof window.firebase.auth === 'function') {
    try {
    const unsubscribe = window.firebase.auth().onAuthStateChanged((user) => {
      if (user && !globalUser) {
        console.log('✅ Auth state change detected:', user);
        
        const userData = {
          id: user.uid,
          email: user.email,
          username: SecurityUtils.sanitizeInput(user.displayName || user.email?.split('@')[0] || 'user'),
          avatar_url: user.photoURL || 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face',
          onboardingComplete: false,
          verified: user.emailVerified,
          created_at: Date.now()
        };
        
        setGlobalUser(userData);
        updateState({ loading: false });
        localStorage.removeItem('authRedirectInitiated');
      }
    });
    
    return () => unsubscribe();
    } catch (e) {
      console.warn('Firebase auth listener setup skipped:', e?.message);
    }
  }
}, [updateState]);

  // Crash reports carry only the anonymous uid (no-op until Sentry is set up).
  useEffect(() => { setMonitoringUser(user?.uid || null); }, [user?.uid]);

  // Load the photo safety model when the listing form opens, so the first
  // photo check is quick.
  useEffect(() => {
    if (appState.showAddItem) warmUpPhotoCheck();
  }, [appState.showAddItem]);

  // Clear chats on sign-out. (Signed-in loading/polling is the shared-chat
  // effect next to openChat; it re-runs when the mode changes.)
  useEffect(() => {
    if (!user) updateState({ chats: [], activeChat: null });
  }, [user, updateState]);

  // Moved to earlier in the component to avoid temporal dead zone error

  // Send to the shared chat (chats/{id}/messages). Shown optimistically; the
  // 4s poll replaces it with the server copy.
  const sendMessage = useCallback(async (messageText) => {
    const text = (messageText || '').trim();
    const chat = appState.activeChat;
    if (!text || !chat || !user?.email) return;

    const tempId = `pending_${Date.now()}`;
    const optimistic = {
      id: tempId,
      sender_id: myUid,
      text,
      created_at: Date.now(),
      timestamp: formatMsgTime(Date.now()),
      pending: true
    };
    setAppState(prev => ({
      ...prev,
      newMessage: '',
      activeChat: prev.activeChat?.id === chat.id
        ? { ...prev.activeChat, messages: [...(prev.activeChat.messages || []), optimistic] }
        : prev.activeChat,
      chats: prev.chats.map(c => c.id === chat.id
        ? { ...c, last_message: text, last_message_at: optimistic.created_at, timestamp: optimistic.timestamp }
        : c)
    }));

    const res = await firebaseNative.sendChatMessage(chat.id, { text });
    setAppState(prev => {
      if (prev.activeChat?.id !== chat.id) return prev;
      const messages = (prev.activeChat.messages || []).map(m => {
        if (m.id !== tempId) return m;
        return res?.success
          ? { ...m, ...msgFromDoc(res.message), pending: false }
          : { ...m, pending: false, failed: true, timestamp: 'Not sent' };
      });
      return { ...prev, activeChat: { ...prev.activeChat, messages } };
    });
    if (!res?.success) console.warn('sendChatMessage failed:', res?.error);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appState.activeChat, user, myUid]);

  useEffect(() => {
    // Aggressive scroll position reset for mobile browsers
    const resetScroll = () => {
      window.scrollTo(0, 0);
      document.body.scrollTop = 0;
      document.documentElement.scrollTop = 0;
    };
    
    // Immediate reset
    resetScroll();
    
    // Prevent scrolling entirely - EXCEPT when form is open
if (!appState.showAddItem) {
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';
  document.body.style.position = 'fixed';
  document.body.style.width = '100%';
  document.body.style.height = '100vh';
} else {
  // Allow scrolling when form is open
  document.body.style.overflow = 'auto';
  document.documentElement.style.overflow = 'auto';
  document.body.style.position = '';
  document.body.style.width = '';
  document.body.style.height = '';
}
    
    // Multiple resets for stubborn mobile browsers
    setTimeout(resetScroll, 0);
    setTimeout(resetScroll, 50);
    setTimeout(resetScroll, 100);
    setTimeout(resetScroll, 200);
    
    // Handle page visibility changes (like refreshes)
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        resetScroll();
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('load', resetScroll);
    window.addEventListener('resize', resetScroll);
    
    return () => {
      document.body.style.overflow = 'auto';
      document.documentElement.style.overflow = 'auto';
      document.body.style.position = '';
      document.body.style.width = '';
      document.body.style.height = '';
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('load', resetScroll);
      window.removeEventListener('resize', resetScroll);
    };
  }, [appState.showAddItem]);

  // Admin dashboard trigger (triple-tap logo or Ctrl+Shift+A) - Development only
  useEffect(() => {
    if (!isDevelopment) return;
    
    let tapCount = 0;
    let tapTimer = null;
    
    const handleKeyPress = (e) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyA') {
        updateState({ showAdminDashboard: !appState.showAdminDashboard });
      }
    };
    
    const handleTripleTap = () => {
      tapCount++;
      if (tapCount === 1) {
        tapTimer = setTimeout(() => {
          tapCount = 0;
        }, 1000);
      } else if (tapCount === 3) {
        clearTimeout(tapTimer);
        tapCount = 0;
        updateState({ showAdminDashboard: !appState.showAdminDashboard });
      }
    };
    
    document.addEventListener('keydown', handleKeyPress);
    // Add triple-tap listener to any logo element
    const logoElement = document.querySelector('[data-logo]');
    if (logoElement) {
      logoElement.addEventListener('click', handleTripleTap);
    }
    
    return () => {
      document.removeEventListener('keydown', handleKeyPress);
      if (logoElement) {
        logoElement.removeEventListener('click', handleTripleTap);
      }
      if (tapTimer) clearTimeout(tapTimer);
    };
  }, [isDevelopment, appState.showAdminDashboard, updateState]);

  // Load seeded items from DataService with performance monitoring
  useEffect(() => {
    const loadSeededItems = async () => {
      try {
        setLoadingItems(true);
        const startTime = performance.now();
        
        // Get items from DataService (will return mock items if no seeded data exists)
        const items = await DataService.getItems({ limit: 300 });

        // Cross-device: also pull active listings posted by ANY user from
        // Firestore (REST, works on iOS) so a seller's listing shows up in other
        // users' feeds. Merge with the local/mock items, deduped by id; newest
        // first. Best-effort — falls back silently if the backend/rules aren't
        // reachable (so single-device still works).
        let merged = items || [];
        try {
          const remote = await firebaseNative.getActiveItems(300);
          if (Array.isArray(remote) && remote.length > 0) {
            const seen = new Set(merged.map(i => i.id));
            const fresh = remote.filter(r => r && r.id && !seen.has(r.id));
            merged = [...fresh, ...merged].sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
          }
        } catch (e) {
          console.warn('Remote feed load skipped:', e?.message);
        }

        const loadTime = performance.now() - startTime;
        console.log(`📦 Loaded ${merged.length} items in ${loadTime.toFixed(2)}ms`);

        setSeededItems(merged);
      } catch (error) {
        console.error('Failed to load seeded items:', error);
        setSeededItems([]); // Fallback to empty array
      } finally {
        setLoadingItems(false);
      }
    };

    loadSeededItems();
  // Reload when the signed-in account changes: real listings need auth to read,
  // so a load that ran before sign-in only had the samples.
  }, [user?.uid]);

  // Make test function available globally for debugging
  useEffect(() => {
    window.testImageGeneration = testImageGeneration;
  }, []); // Load once when component mounts

  // Check for stored user to maintain session across reloads
  const hasStoredUser = () => {
    try {
      const savedUser = localStorage.getItem('swipecity_user');
      const nativeUser = localStorage.getItem('swipecity_native_user'); 
      const demoUser = localStorage.getItem('swipecity_demo_user');
      return !!(savedUser || nativeUser || demoUser);
    } catch {
      return false;
    }
  };
  
  const userInStorage = hasStoredUser();

  // Legacy auth modal code removed - using Firebase AuthModal instead

  // Wait for auth to finish initializing BEFORE deciding onboarding. On a
  // WebView reload (e.g. iOS evicting the view after the native camera closes)
  // auth re-initializes asynchronously; evaluating the onboarding gate during
  // that window — before the profile/onboarding flag is restored — would flash
  // an already-onboarded user into the survey and trap them.
  if (authLoading) {
    return <LoadingScreen />;
  }

  // Onboarding gate — deterministic, independent of the tangled demo/global/auth
  // user state. Show the survey to a genuinely signed-in user (isAuthenticated is
  // false for the anonymous demo-browse user) who hasn't finished onboarding on
  // this device. Completion is recorded per-user in localStorage.
  const onboardingDoneForUser = (() => {
    try {
      return !!user?.uid && localStorage.getItem('swipecity_onboarding_complete_' + user.uid) === 'true';
    } catch {
      return false;
    }
  })();
  const shouldShowOnboarding = isAuthenticated && !!user?.uid && !onboardingDoneForUser;

  // Bypass straight to the main app for the demo-browse user and for signed-in
  // users who have already onboarded; otherwise run the onboarding survey.
  if (userInStorage && !shouldShowOnboarding) {
    // Demo browser or returning, onboarded user — go to main app
  } else if (shouldShowOnboarding) {
    console.log('Showing onboarding, step:', appState.onboardingStep);
    
    /* BACKUP: Original complex onboarding flow removed for streamlined version
       - Categories grid selection (removed)
       - Complex shopping style selection (simplified)
       - Kept structure for easy reversion if needed
    */
    
    // Step 1: What are you shopping for?
    if (appState.onboardingStep === 1) {
      // Amazon-inspired categories
      const shoppingCategories = [
        { id: 'electronics', label: 'Electronics' },
        { id: 'clothing', label: 'Clothing' },
        { id: 'shoes', label: 'Shoes' },
        { id: 'home', label: 'Home & Garden' },
        { id: 'sports', label: 'Sports & Outdoors' },
        { id: 'books', label: 'Books' },
        { id: 'toys', label: 'Toys & Games' },
        { id: 'beauty', label: 'Beauty & Health' },
        { id: 'automotive', label: 'Automotive' },
        { id: 'jewelry', label: 'Jewelry' },
        { id: 'baby', label: 'Baby & Kids' },
        { id: 'tools', label: 'Tools & DIY' },
        { id: 'music', label: 'Music' },
        { id: 'art', label: 'Art & Crafts' },
        { id: 'furniture', label: 'Furniture' },
        { id: 'vintage', label: 'Vintage' }
      ];

      const selectedCategories = appState.selectedShoppingCategories || [];

      return (
        <div style={{
          minHeight: '100vh',
          background: '#111111',
          color: 'white',
          padding: '20px',
          textAlign: 'center',
          paddingTop: 'max(30px, env(safe-area-inset-top) + 10px)',
          paddingBottom: '160px', // Space for OnboardingButtonBar
          display: 'flex',
          flexDirection: 'column'
        }}>
          {/* Compact Header */}
          <div style={{ marginBottom: '15px' }}>
            <Glyph name="bag" size={48} />
            <h1 style={{fontSize: '22px', marginBottom: '8px', margin: '0 0 8px 0', fontWeight: '700'}}>
              What are you shopping for?
            </h1>
            <p style={{fontSize: '14px', opacity: 0.9, maxWidth: '280px', margin: '0 auto'}}>
              Select categories you're interested in
            </p>
          </div>
          
          {/* Selected categories display */}
          {selectedCategories.length > 0 && (
            <div style={{
              marginBottom: '20px',
              padding: '12px',
              background: 'rgba(255,255,255,0.1)',
              borderRadius: '10px',
              maxWidth: '350px',
              margin: '0 auto 20px',
              border: '1px solid rgba(255,255,255,0.2)'
            }}>
              <div style={{ fontSize: '14px', marginBottom: '8px', opacity: 0.9, fontWeight: 'bold' }}>
                Selected ({selectedCategories.length}):
              </div>
              <div style={{ fontSize: '11px', opacity: 0.8, lineHeight: '1.4' }}>
                {selectedCategories.map(cat => {
                  const category = shoppingCategories.find(c => c.id === cat);
                  return category ? category.label : '';
                }).join(', ')}
              </div>
            </div>
          )}

          {/* Category grid - Maximum space for easy selection */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '8px',
            marginBottom: '10px',
            maxWidth: '350px',
            margin: '0 auto 10px',
            maxHeight: '280px',
            overflowY: 'auto',
            padding: '5px'
          }}>
            {shoppingCategories.map((category) => {
              const isSelected = selectedCategories.includes(category.id);
              return (
                <button
                  key={category.id}
                  onClick={() => {
                    const newCategories = isSelected
                      ? selectedCategories.filter(c => c !== category.id)
                      : [...selectedCategories, category.id];
                    updateState({ selectedShoppingCategories: newCategories });
                  }}
                  style={{
                    padding: '12px 6px',
                    borderRadius: '8px',
                    border: isSelected ? '2px solid #111111' : '2px solid rgba(255,255,255,0.3)',
                    background: isSelected ? 'rgba(17,17,17,0.2)' : 'rgba(255,255,255,0.1)',
                    color: 'white',
                    fontSize: '12px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    transition: 'all 0.2s ease',
                    transform: isSelected ? 'scale(0.95)' : 'scale(1)',
                    fontWeight: isSelected ? 'bold' : 'normal',
                    minHeight: '44px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                >
                  {category.label}
                  {isSelected && (
                    <span style={{ marginLeft: '5px', color: '#111111' }}>✓</span>
                  )}
                </button>
              );
            })}
          </div>
          
          
          <OnboardingButtonBar
            showBack={false}
            showSkip={true}
            onSkip={() => updateState({ selectedShoppingCategories: [], onboardingStep: 2 })}
            onNext={() => {
              console.log('Continue clicked, selected categories:', selectedCategories);
              updateState({ onboardingStep: 2 });
            }}
          />
        </div>
      );
    }
    
    // Step 2: Budget Range
    if (appState.onboardingStep === 2) {
      return (
        <div style={{
          minHeight: '100vh',
          background: '#111111',
          color: 'white',
          padding: '20px',
          textAlign: 'center',
          paddingTop: 'max(30px, env(safe-area-inset-top) + 10px)',
          paddingBottom: '140px' // Space for lower OnboardingButtonBar
        }}>
          <div style={{ marginBottom: '40px' }}>
            <Glyph name="money" size={64} />
            <h1 style={{fontSize: '28px', marginBottom: '15px', margin: '0 0 15px 0', fontWeight: '700'}}>
              What's your budget?
            </h1>
            <p style={{margin: '0', fontSize: '16px', opacity: 0.9}}>
              Set your spending range to see items that fit your budget
            </p>
          </div>
          
          <div style={{ 
            background: 'rgba(255,255,255,0.15)', 
            borderRadius: '20px', 
            padding: '30px', 
            maxWidth: '400px', 
            margin: '0 auto 40px' 
          }}>
            <div style={{ marginBottom: '30px' }}>
              <div style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '10px' }}>
                ${appState.minPrice} - ${appState.maxPrice}
              </div>
              
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '10px', fontSize: '14px' }}>
                  Minimum Price
                </label>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <button
                    onClick={() => {
                      const newValue = Math.max(5, appState.minPrice - 10);
                      updateState({ 
                        minPrice: newValue,
                        maxPrice: Math.max(newValue + 10, appState.maxPrice)
                      });
                    }}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      color: 'white',
                      border: '1px solid rgba(255,255,255,0.5)',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      fontSize: '18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    -
                  </button>
                  <div
                    onClick={() => {
                      const input = prompt('Enter minimum price:', appState.minPrice);
                      if (input !== null) {
                        const value = parseInt(input) || 5;
                        const validValue = Math.min(Math.max(5, value), appState.maxPrice - 10);
                        updateState({ 
                          minPrice: validValue,
                          maxPrice: Math.max(validValue + 10, appState.maxPrice)
                        });
                      }
                    }}
                    style={{
                      cursor: 'pointer',
                      fontSize: '16px',
                      fontWeight: 'bold',
                      padding: '8px 15px',
                      background: 'rgba(255,255,255,0.1)',
                      borderRadius: '8px',
                      textAlign: 'center'
                    }}
                  >
                    ${appState.minPrice}
                  </div>
                  <button
                    onClick={() => {
                      const newValue = Math.min(appState.maxPrice - 10, appState.minPrice + 10);
                      updateState({ 
                        minPrice: newValue,
                        maxPrice: Math.max(newValue + 10, appState.maxPrice)
                      });
                    }}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      color: 'white',
                      border: '1px solid rgba(255,255,255,0.5)',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      fontSize: '18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    +
                  </button>
                </div>
                <input
                  type="range"
                  min="5"
                  max="1000"
                  value={appState.minPrice}
                  onChange={(e) => {
                    const newMin = parseInt(e.target.value);
                    updateState({ 
                      minPrice: newMin,
                      maxPrice: Math.max(newMin + 10, appState.maxPrice)
                    });
                  }}
                  style={{
                    width: '100%',
                    height: '20px',
                    borderRadius: '10px',
                    background: 'rgba(255,255,255,0.3)',
                    outline: 'none',
                    cursor: 'pointer',
                    WebkitAppearance: 'none',
                    MozAppearance: 'none',
                    appearance: 'none'
                  }}
                />
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '10px', fontSize: '14px' }}>
                  Maximum Price
                </label>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <button
                    onClick={() => {
                      const newValue = Math.max(appState.minPrice + 10, appState.maxPrice - 10);
                      updateState({ 
                        maxPrice: newValue,
                        minPrice: Math.min(appState.minPrice, newValue - 10)
                      });
                    }}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      color: 'white',
                      border: '1px solid rgba(255,255,255,0.5)',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      fontSize: '18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    -
                  </button>
                  <div
                    onClick={() => {
                      const input = prompt('Enter maximum price:', appState.maxPrice);
                      if (input !== null) {
                        const value = parseInt(input) || 100;
                        const validValue = Math.max(appState.minPrice + 10, value);
                        updateState({ 
                          maxPrice: validValue,
                          minPrice: Math.min(appState.minPrice, validValue - 10)
                        });
                      }
                    }}
                    style={{
                      cursor: 'pointer',
                      fontSize: '16px',
                      fontWeight: 'bold',
                      padding: '8px 15px',
                      background: 'rgba(255,255,255,0.1)',
                      borderRadius: '8px',
                      textAlign: 'center'
                    }}
                  >
                    ${appState.maxPrice}
                  </div>
                  <button
                    onClick={() => {
                      const newValue = Math.min(2000, appState.maxPrice + 10);
                      updateState({ 
                        maxPrice: newValue,
                        minPrice: Math.min(appState.minPrice, newValue - 10)
                      });
                    }}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      color: 'white',
                      border: '1px solid rgba(255,255,255,0.5)',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      fontSize: '18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    +
                  </button>
                </div>
                <input
                  type="range"
                  min="10"
                  max="2000"
                  value={appState.maxPrice}
                  onChange={(e) => {
                    const newMax = parseInt(e.target.value);
                    updateState({ 
                      maxPrice: newMax,
                      minPrice: Math.min(appState.minPrice, newMax - 10)
                    });
                  }}
                  style={{
                    width: '100%',
                    height: '20px',
                    borderRadius: '10px',
                    background: 'rgba(255,255,255,0.3)',
                    outline: 'none',
                    cursor: 'pointer',
                    WebkitAppearance: 'none',
                    MozAppearance: 'none',
                    appearance: 'none'
                  }}
                />
              </div>
            </div>
            
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              {[
                { min: 10, max: 50, label: 'Under $50' },
                { min: 25, max: 200, label: '$25-200' },
                { min: 100, max: 500, label: '$100-500' },
                { min: 200, max: 1000, label: '$200+' }
              ].map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => updateState({ minPrice: preset.min, maxPrice: preset.max })}
                  style={{
                    background: 'rgba(255,255,255,0.3)',
                    color: 'white',
                    border: '1px solid rgba(255,255,255,0.5)',
                    borderRadius: '15px',
                    padding: '8px 12px',
                    fontSize: '12px',
                    cursor: 'pointer'
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          
          <OnboardingButtonBar
            onBack={() => updateState({ onboardingStep: 1 })}
            onNext={() => updateState({ onboardingStep: 3 })}
          />
        </div>
      );
    }
    
    // Step 3: City selection
    if (appState.onboardingStep === 3) {
      return (
        <div style={{
          minHeight: '100vh',
          background: '#111111',
          color: 'white',
          padding: '15px',
          textAlign: 'center',
          paddingTop: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
            ? 'max(50px, env(safe-area-inset-top) + 25px)' // More top padding on Android for camera notch
            : 'max(20px, env(safe-area-inset-top) + 5px)', // Original iOS padding
          paddingBottom: '140px' // Space for lower OnboardingButtonBar
        }}>
          <div style={{ marginBottom: '15px' }}>
            <Glyph name="pin" size={52} />
            <h1 style={{fontSize: '24px', marginBottom: '8px', margin: '0 0 8px 0', fontWeight: '700'}}>
              Which cities do you want to shop?
            </h1>
            <p style={{margin: '0', fontSize: '14px', opacity: 0.9}}>
              Pick the cities you'll browse. You can change this anytime — leave them all off to see every city.
            </p>
          </div>
          
          <div style={{
            background: 'rgba(255,255,255,0.15)',
            borderRadius: '20px',
            padding: '15px',
            maxWidth: '400px',
            margin: '0 auto 15px'
          }}>
            <div style={{ fontSize: '13px', opacity: 0.85, marginBottom: '12px' }}>
              {(!appState.selectedCities || appState.selectedCities.length === 0)
                ? 'No cities selected — you\'ll see listings from everywhere.'
                : `${appState.selectedCities.length} ${appState.selectedCities.length === 1 ? 'city' : 'cities'} selected, plus anything within ${NEARBY_MILES} miles.`}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
              {SUPPORTED_CITIES.map((city) => {
                const selected = (appState.selectedCities || []).includes(city);
                return (
                  <button
                    key={city}
                    onClick={() => {
                      const set = appState.selectedCities || [];
                      const next = selected ? set.filter(c => c !== city) : [...set, city];
                      updateState({ selectedCities: next });
                    }}
                    style={{
                      background: selected ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.2)',
                      color: selected ? '#111111' : 'white',
                      border: '1px solid rgba(255,255,255,0.5)',
                      borderRadius: '15px',
                      padding: '8px 12px',
                      fontSize: '12px',
                      fontWeight: '500',
                      cursor: 'pointer'
                    }}
                  >
                    {city}
                  </button>
                );
              })}
            </div>
          </div>
          
          <OnboardingButtonBar
            onBack={() => updateState({ onboardingStep: 2 })}
            onNext={() => updateState({ onboardingStep: 4 })}
          />
        </div>
      );
    }
    
    // Step 4: Final preferences
    if (appState.onboardingStep === 4) {
      return (
        <div style={{
          minHeight: '100vh',
          background: '#FFC20E',
          color: '#111111',
          padding: '20px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          paddingTop: 'max(30px, env(safe-area-inset-top) + 10px)',
          paddingBottom: '140px' // Space for lower OnboardingButtonBar
        }}>
          <div style={{ marginBottom: '30px' }}>
            <Glyph name="spark" size={64} />
            <h1 style={{fontSize: '28px', marginBottom: '10px', margin: '0 0 10px 0', fontWeight: '700'}}>
              Final touches
            </h1>
            <p style={{margin: '0', fontSize: '16px', opacity: 0.8}}>
              A couple quick preferences to personalize your experience
            </p>
          </div>
          
          <div style={{ 
            background: 'rgba(255,255,255,0.8)', 
            borderRadius: '20px', 
            padding: '25px', 
            maxWidth: '400px', 
            margin: '0 auto 30px',
            textAlign: 'left'
          }}>
            <div style={{ marginBottom: '25px' }}>
              <h3 style={{ margin: '0 0 15px 0', fontSize: '16px' }}>Item condition preference</h3>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {[
                  { value: 'new', label: 'New only' },
                  { value: 'like-new', label: 'Like new' },
                  { value: 'good', label: 'Good condition' },
                  { value: 'any', label: 'Any condition' }
                ].map((condition) => (
                  <button
                    key={condition.value}
                    onClick={() => updateState({ conditionPreference: condition.value })}
                    style={{
                      background: appState.conditionPreference === condition.value ? '#111111' : '#f5f5f5',
                      color: appState.conditionPreference === condition.value ? 'white' : '#111111',
                      border: '1px solid #ddd',
                      borderRadius: '15px',
                      padding: '8px 12px',
                      fontSize: '12px',
                      cursor: 'pointer'
                    }}
                  >
                    {condition.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <OnboardingButtonBar
            onBack={() => updateState({ onboardingStep: 3 })}
            onNext={async () => {
              console.log('🎉 Completing onboarding...');

              // Save preferences using the auth context
              const preferences = {
                searchKeywords: appState.searchKeywords,
                categories: appState.selectedShoppingCategories || [],
                minPrice: appState.minPrice,
                maxPrice: appState.maxPrice,
                cities: appState.selectedCities,
                conditionPreference: appState.conditionPreference
              };
              
              const result = await savePreferences(preferences);

              // Record completion per-user so onboarding doesn't re-run for them.
              // This is the source of truth the onboarding gate checks.
              try {
                if (user?.uid) {
                  localStorage.setItem('swipecity_onboarding_complete_' + user.uid, 'true');
                }
              } catch (e) { /* ignore storage errors */ }

              if (result.success) {
                console.log('✅ Onboarding completed successfully!');
              } else {
                console.error('❌ Failed to save preferences:', result.error);
              }
            }}
            nextText="Start shopping"
          />
        </div>
      );
    }

    // BACKUP: Old onboarding step 2 removed - can be restored if needed
    return null;
  }


  // Show loading screen while auth is initializing
  if (authLoading) {
    return <LoadingScreen />;
  }
  
  // Show error screen if auth failed
  if (authError && authError !== 'Firebase unavailable - using offline mode') {
    return <ErrorScreen authError={authError} />;
  }

  // Show admin dashboard if enabled (development only)
  if (isDevelopment && appState.showAdminDashboard) {
    return <AdminDashboard onClose={() => updateState({ showAdminDashboard: false })} />;
  }

  // Main Interface
  return (
    <>
      {/* Firebase Authentication Modal - Only show when user tries protected actions */}
      <AuthModal 
        isOpen={appState.showAuthModal} 
        onClose={() => updateState({ showAuthModal: false })} 
        onShowTerms={() => updateState({ showTermsOfService: true })}
        onShowPrivacy={() => updateState({ showPrivacyPolicy: true })}
      />
      
      {appState.currentMode === 'buyer' ? (
      <div style={{
        minHeight: '100vh',
        background: T.ground,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android' 
          ? '120px' // More space for Android (nav bar + bottom nav)
          : '75px' // iOS space
      }}>

        {/* Swipe Cards */}
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-start',
          padding: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
            ? '60px 20px 0 20px' // More top padding on Android to move card down
            : '20px 20px 0 20px', // Original iOS padding
          position: 'relative',
          minHeight: 0
        }}>
              <header style={{ width: '100%', maxWidth: '350px', marginBottom: '12px', background: T.ink, color: T.paper, borderRadius: '16px', padding: '10px 10px 10px 16px', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontFamily: T.font }}>
                <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 800, letterSpacing: '-0.4px' }}>SwipeCity</h1>
                {(() => {
                  const cities = appState.selectedCities || [];
                  const label = cities.length === 0 ? 'All cities' : cities.length === 1 ? cities[0] : `${cities.length} cities`;
                  const b = badgeFor(cities[0] || 'All');
                  return (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '36px', padding: '0 12px 0 4px', borderRadius: '999px', background: T.paper, color: T.ink, fontSize: '13px', fontWeight: 700, maxWidth: '190px' }}>
                      <span aria-hidden="true" style={{ width: '28px', height: '28px', flexShrink: 0, borderRadius: '50%', background: cities.length ? b.color : T.yellow, color: T.ink, fontSize: '14px', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {cities.length ? b.letter : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.ink} strokeWidth="2.6" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>}
                      </span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                    </span>
                  );
                })()}
              </header>
          {currentItem ? (
            <div style={{
              position: 'relative',
              width: '100%',
              maxWidth: '350px',
              height: 'calc(100vh - 310px)',
              maxHeight: '720px'
            }}>
              <div
                style={{
                  position: 'absolute',
                  top: 'max(0px, env(safe-area-inset-top))',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  background: T.paper,
                  borderRadius: '20px',
                  border: `2px solid ${T.ink}`,
                  boxSizing: 'border-box',
                  fontFamily: T.font,
                  overflow: 'hidden',
                  cursor: 'grab',
                  transform: `translate(${appState.dragOffset.x}px, ${appState.dragOffset.y}px) rotate(${appState.dragOffset.x * 0.1}deg)`,
                  transition: appState.isDragging ? 'none' : 'transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                  zIndex: 10
                }}
                onMouseDown={(e) => handleDragStart(e.clientX, e.clientY)}
                onMouseMove={(e) => handleDragMove(e.clientX, e.clientY)}
                onMouseUp={handleDragEnd}
                onMouseLeave={handleDragEnd}
                onTouchStart={(e) => {
                  e.preventDefault(); // Prevents text selection
                  const touch = e.touches[0];
                  handleDragStart(touch.clientX, touch.clientY);
                }}
                onTouchMove={(e) => {
                  e.preventDefault(); // Prevents scrolling interference
                  const touch = e.touches[0];
                  handleDragMove(touch.clientX, touch.clientY);
                }}
                onTouchEnd={handleDragEnd}
              >
                <div style={{
                  height: '50%',
                  backgroundColor: T.photo,
                  backgroundImage: `url(${currentItem.image_url})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  position: 'relative'
                }}>
                  <div style={{
                    position: 'absolute',
                    top: '20px',
                    left: '20px',
                    background: T.paper,
                    color: T.ink,
                    border: `3px solid ${T.ink}`,
                    padding: '8px 18px',
                    borderRadius: '12px',
                    fontSize: '20px',
                    fontWeight: 900,
                    letterSpacing: '1px',
                    transform: `scale(${Math.abs(appState.dragOffset.x) > 15 && appState.dragOffset.x < 0 ? 1 : 0}) rotate(-15deg)`,
                    transition: 'transform 0.2s ease'
                  }}>
                    PASS
                  </div>
                  <div style={{
                    position: 'absolute',
                    top: '20px',
                    right: '20px',
                    background: T.yellow,
                    color: T.ink,
                    border: `3px solid ${T.ink}`,
                    padding: '8px 18px',
                    borderRadius: '12px',
                    fontSize: '20px',
                    fontWeight: 900,
                    letterSpacing: '1px',
                    transform: `scale(${Math.abs(appState.dragOffset.x) > 15 && appState.dragOffset.x > 0 ? 1 : 0}) rotate(15deg)`,
                    transition: 'transform 0.2s ease'
                  }}>
                    LIKE
                  </div>
                  
                  {isSampleItem(currentItem) && (
                    <div style={{
                      position: 'absolute',
                      top: '15px',
                      left: '15px',
                      background: 'rgba(0,0,0,0.65)',
                      color: 'white',
                      padding: '5px 10px',
                      borderRadius: '12px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      letterSpacing: '0.5px',
                      zIndex: 10
                    }}>
                      SAMPLE
                    </div>
                  )}

                    <div style={{ position: 'absolute', bottom: '15px', left: '15px', background: T.ink, color: T.paper, padding: '6px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 700, pointerEvents: 'none', zIndex: 10 }}>Swipe photo · Scroll details</div>
                  {/* Report Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      
                      // Anti-spam protection - 3 reports per day
                      if (appState.userReportCount >= 3) {
                        alert('You have reached the daily report limit (3 reports). Please try again tomorrow.');
                        return;
                      }
                      
                      if (appState.reportedItems.has(currentItem.id)) {
                        alert('You have already reported this item.');
                        return;
                      }
                      
                      // Open report modal
                      updateState({
                        showReportModal: true,
                        reportingItem: currentItem,
                        selectedReportReason: ''
                      });
                    }}
                    style={{
                      position: 'absolute',
                      bottom: '15px',
                      right: '15px',
                      background: T.paper,
                      color: T.ink,
                      border: `2px solid ${T.ink}`,
                      borderRadius: '50%',
                      width: '44px',
                      height: '44px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 10
                    }}
                    aria-label="Report listing"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 21V4h11l-1.5 4L16 12H5" /></svg>
                  </button>
                </div>

                <div style={{ height: '48px', boxSizing: 'border-box', background: T.yellow, borderTop: `2px solid ${T.ink}`, borderBottom: `2px solid ${T.ink}`, padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px', color: T.ink }}>{currentItem.condition || 'Used'}</span>
                  <span style={{ fontSize: '28px', fontWeight: 900, letterSpacing: '-1px', color: T.ink }}>${currentItem.price}</span>
                </div>
		<div
		  role="region"
		  aria-label="Listing details"
		  tabIndex={0}
		  onTouchStart={(e) => e.stopPropagation()}
		  onTouchMove={(e) => e.stopPropagation()}
		  onTouchEnd={(e) => e.stopPropagation()}
		  style={{ padding: '14px 16px 16px', height: 'calc(50% - 48px)', boxSizing: 'border-box', overflowY: 'auto', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
		>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '15px' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '24px', fontWeight: 800, letterSpacing: '-0.6px', lineHeight: 1.1, color: T.ink }}>{currentItem.title}</h3>
                      <p style={{ margin: '6px 0 0', fontSize: '14px', color: T.muted }}>
                        Sold by <span 
                          onClick={() => {
                            // Find the seller from our seeded users
                            const sellerBio = (() => {
                              // Check if we have the seller in our mock users
                              const mockSeller = appState.users[currentItem.seller_id];
                              if (mockSeller && mockSeller.bio) {
                                return mockSeller.bio;
                              }
                              
                              // Default bios based on seller username patterns
                              const sellerBios = {
                                'MikeTheCollector': 'Long-time collector of vintage items and tech gadgets. Always looking for unique finds!',
                                'SarahStylesLiving': 'Interior designer selling carefully curated home pieces. All items from smoke-free, pet-free home.',
                                'TechEnthusiast92': 'Software engineer who loves trying new tech. Always upgrading, so selling previous generation items.',
                                'OutdoorAdventurer': 'Hiking and camping gear enthusiast. Selling quality outdoor equipment that\'s been well cared for.',
                                'MinimalistMom': 'Decluttering family home. Selling kids items, household goods, and more. Everything clean and well-maintained.',
                                'VintageVinylVibe': 'Record collector for 20+ years. Selling duplicates and items that need new homes. All records tested.',
                                'CollegeGradSale': 'Recent graduate selling furniture and electronics before moving. Everything priced to sell quickly!',
                                'FashionistaFinds': 'Fashion lover with too many clothes! Selling designer and contemporary pieces in excellent condition.'
                              };
                              
                              return sellerBios[currentItem.seller_name] || (currentItem.seller_reviews != null && currentItem.seller_rating != null ? `${currentItem.seller_name} has ${currentItem.seller_reviews} reviews and a ${currentItem.seller_rating} star rating.` : `${currentItem.seller_name} sells on SwipeCity${(currentItem.city || currentItem.location) ? ` in ${currentItem.city || currentItem.location}` : ''}.`);
                            })();
                            
                            alert(`${currentItem.seller_name}\n${currentItem.seller_rating != null ? `${currentItem.seller_rating} rating (${currentItem.seller_reviews || 0} reviews)\n` : ''}${currentItem.city || currentItem.location || 'Location not specified'}\n\n${sellerBio}`);
                          }}
                          style={{ 
                            fontWeight: 700,
                            color: T.ink,
                            cursor: 'pointer',
                            textDecoration: 'underline',
                            textDecorationColor: T.yellow,
                            textDecorationThickness: '3px',
                            textUnderlineOffset: '3px'
                          }}
                        >{currentItem.seller_name}</span>
                      </p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      {/* Only show a badge for verified sellers; hide the
                          "Unverified" badge until a real verification flow exists. */}
                      {currentItem.verified && (
                        <div style={{
                          background: T.ink,
                          color: T.yellow,
                          padding: '4px 10px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 800,
                          marginBottom: '5px'
                        }}>
                          Verified
                        </div>
                      )}
                      {currentItem.seller_rating != null && (
                        <div style={{ fontSize: '13px', fontWeight: 700, color: T.ink }}>{currentItem.seller_rating}/5 <span style={{ color: T.muted, fontWeight: 500 }}>({currentItem.seller_reviews || 0})</span></div>
                      )}
                    </div>
                  </div>

                  {/* Simplified Seller Information */}
                  {(() => {
                    const seller = appState.users[currentItem.seller_id];
                    if (!seller) return null;
                    
                    // Algorithm-based badge calculation
                    const calculateBadges = (seller) => {
                      const badges = [];
                      
                      // VERIFIED badge: Basic verification (phone + email)
                      if (seller.phoneVerified && seller.emailVerified) {
                        badges.push('verified');
                      }
                      
                      // TOP SELLER badge: High rating (4.5+) + lots of sales (20+) + good reviews (15+)
                      if (seller.rating >= 4.5 && seller.totalSales >= 20 && seller.reviewCount >= 15) {
                        badges.push('top-seller');
                      }
                      
                      // FAST badge: Quick response time (under 2 hours)
                      const sellerRt = seller.responseTime || '';
                      const responseHours = parseFloat(sellerRt.replace(/[^0-9.]/g, ''));
                      const responseUnit = sellerRt.includes('m') ? 'minutes' : 'hours';
                      const actualHours = responseUnit === 'minutes' ? responseHours / 60 : responseHours;
                      if (actualHours <= 2) {
                        badges.push('fast-responder');
                      }
                      
                      return badges;
                    };
                    
                    const earnedBadges = calculateBadges(seller);
                    
                    return (
                      <div style={{
                        background: T.paper,
                        border: `2px solid ${T.ink}`,
                        borderRadius: '14px',
                        padding: '12px',
                        marginBottom: '15px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                          <img
                            src={seller.avatar}
                            alt={seller.name}
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: `2px solid ${T.ink}`
                            }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '15px', fontWeight: 800, color: T.ink }}>
                                {seller.name}
                              </span>
                            </div>
                            <div style={{ fontSize: '12px', color: '#4A4A4A' }}>
                              Seller since {new Date(seller.joinDate).getFullYear()}
                            </div>
                          </div>
                        </div>
                        
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: '13px', color: T.muted }}>
                            <span><strong style={{ color: T.ink }}>{seller.rating}/5</strong> ({seller.reviewCount})</span>
                            <span>{seller.totalSales} sales</span>
                            <span>Replies in {seller.responseTime}</span>
                          </div>
                        </div>
                        
                        {earnedBadges.length > 0 && (
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {earnedBadges.map(badge => (
                              <span
                                key={badge}
                                style={{
                                  background: badge === 'top-seller' ? T.yellow : T.ink,
                                  color: badge === 'top-seller' ? T.ink : T.paper,
                                  border: `2px solid ${T.ink}`,
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 800
                                }}
                              >
                                {badge === 'verified' ? 'Verified' :
                                 badge === 'top-seller' ? 'Top seller' :
                                 badge === 'fast-responder' ? 'Fast replies' :
                                 badge.toUpperCase()}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <p style={{ color: '#333333', margin: '10px 0', fontSize: '15px', lineHeight: 1.45 }}>{currentItem.description}</p>
                  
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '15px' }}>
                    {(() => {
                      const place = currentItem.city || currentItem.location || '';
                      const b = badgeFor(place);
                      return (
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', color: T.ink, fontSize: '14px', fontWeight: 600 }}>
                          <span aria-hidden="true" style={{ width: '26px', height: '26px', borderRadius: '50%', background: b.color, fontSize: '13px', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{b.letter}</span>
                          {place || 'Location not specified'}
                          {currentItem.milesAway >= 1 && (
                            <span style={{ color: T.muted, fontWeight: 500 }}>· {Math.round(currentItem.milesAway)} mi away</span>
                          )}
                        </span>
                      );
                    })()}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                      {typeof currentItem.likes_count === 'number' && (
                        <span style={{ color: T.muted, fontSize: '13px', fontWeight: 600 }}>{currentItem.likes_count} likes</span>
                      )}
                      {!isSampleItem(currentItem) && (
                        <button
                          type="button"
                          aria-label="Share this listing"
                          onPointerDown={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onTouchStart={(e) => e.stopPropagation()}
                          onClick={async (e) => {
                            e.stopPropagation();
                            const result = await shareListing(currentItem);
                            if (result === 'copied') showToast('Link copied');
                            else if (result === 'failed') showToast("Couldn't share this one");
                          }}
                          style={{ display: 'flex', alignItems: 'center', gap: '6px', background: T.paper, color: T.ink, border: `2px solid ${T.ink}`, borderRadius: '999px', padding: '6px 12px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
                          Share
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div style={{
              textAlign: 'center',
              color: T.ink,
              background: T.paper,
              border: `2px solid ${T.ink}`,
              borderRadius: '20px',
              padding: '32px 24px',
              maxWidth: '350px',
              boxSizing: 'border-box',
              fontFamily: T.font
            }}>
              {(appState.selectedCities && appState.selectedCities.length > 0) ? (
                <>
                  <h2 style={{ margin: '0 0 12px', fontSize: '22px', fontWeight: 800 }}>No listings in your cities yet</h2>
                  <p style={{ marginBottom: '20px' }}>
                    Nothing is listed in {appState.selectedCities.length === 1 ? appState.selectedCities[0] : 'your selected cities'} right now. Try browsing every city.
                  </p>
                  <button
                    onClick={() => updateState({ selectedCities: [], currentItemIndex: 0 })}
                    style={{
                      background: T.ink,
                      color: T.paper,
                      border: 'none',
                      borderRadius: '999px',
                      minHeight: '48px',
                      padding: '0 28px',
                      fontSize: '15px',
                      fontWeight: 800,
                      fontFamily: T.font,
                      cursor: 'pointer'
                    }}
                  >
                    Show all cities
                  </button>
                </>
              ) : (
                <>
                  <h2 style={{ margin: '0 0 12px', fontSize: '22px', fontWeight: 800 }}>{items.length === 0 ? 'Nothing for sale near you yet' : "You've seen everything nearby"}</h2>
                  <p style={{ marginBottom: '20px' }}>{items.length === 0 ? 'Be the first: tap Sell to list something.' : 'Check back later for new listings'}</p>
                  {items.length > 0 && (
                  <button
                    onClick={() => updateState({ currentItemIndex: 0 })}
                    style={{
                      background: T.ink,
                      color: T.paper,
                      border: 'none',
                      borderRadius: '999px',
                      minHeight: '48px',
                      padding: '0 28px',
                      fontSize: '15px',
                      fontWeight: 800,
                      fontFamily: T.font,
                      cursor: 'pointer'
                    }}
                  >
                    Start Over
                  </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

{/* Action Buttons - Bottom layout - Only show in swipe view and not when showing other modals */}
{appState.currentView === 'swipe' && !appState.showChats && !appState.activeChat && !appState.showProfile && !appState.showSavedItems && (
<div style={{
  position: 'fixed',
  bottom: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
    ? '130px' // Higher on Android to clear system nav + bottom nav
    : 'calc(70px + env(safe-area-inset-bottom))', // clear the bottom bar, which grows by the home-indicator inset
  left: 0,
  right: 0,
  maxWidth: '390px', margin: '0 auto',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0 20px',
  zIndex: 1000
}}>
  {/* Left - Undo button (only shows after passing) */}
      <div style={{ width: '60px', flexShrink: 0, display: 'flex', justifyContent: 'flex-start' }}>
    {appState.canUndo && (
      <button
        aria-label="Undo last pass"
        onClick={handleUndo}
        style={{
          width: '48px',
          height: '48px',
          borderRadius: '50%',
          border: `2px solid ${T.ink}`,
          background: T.paper,
          color: T.ink,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          WebkitTapHighlightColor: 'transparent',
          touchAction: 'manipulation',
          userSelect: 'none',
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={T.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
      </button>
    )}
  </div>
  
  {/* Center - Save for Later button */}
  <button
    onClick={handleSaveForLater}
    disabled={!currentItem || appState.isDragging}
    style={{
      minWidth: '180px',
      height: '56px',
      padding: '0 20px',
      borderRadius: '28px',
      border: `2px solid ${T.ink}`,
      background: T.ink,
      color: T.paper,
      fontFamily: T.font,
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '8px',
      opacity: (!currentItem || appState.isDragging) ? 0.5 : 1,
      fontSize: '16px',
      fontWeight: 800,
      WebkitTapHighlightColor: 'transparent',
      touchAction: 'manipulation',
      userSelect: 'none'
    }}
  >
    <span>Save</span>
    <span style={{
      background: T.yellow,
      color: T.ink,
      borderRadius: '999px',
      padding: '2px 8px',
      fontSize: '12px',
      fontWeight: 800
    }}>
      {appState.dailySaveCount}/{appState.maxDailySaves}
    </span>
  </button>
  
  {/* Right - View Saved button */}
      <div style={{ width: '60px', flexShrink: 0, display: 'flex', justifyContent: 'flex-end' }}>
    <button
        aria-label={'View saved items: ' + appState.savedItems.length}
      onClick={() => updateState({ showSavedItems: true })}
      style={{
          width: '60px',
          height: '48px',
          borderRadius: '24px',
        border: `2px solid ${T.ink}`,
        background: T.yellow,
        color: T.ink,
        cursor: 'pointer',
        fontFamily: T.font,
        fontSize: '11px',
        fontWeight: 800,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '2px',
        WebkitTapHighlightColor: 'transparent',
        touchAction: 'manipulation',
        userSelect: 'none'
      }}
    >
        <span style={{ fontSize: '11px' }}>Saved</span>
        <span style={{ fontSize: '11px' }}>{appState.savedItems.length}</span>
    </button>
  </div>
</div>
)}


        {/* Match Animation Modal */}
        {appState.showMatchAnimation && appState.matchedItem && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}>
            <div style={{
              background: 'white',
              borderRadius: '20px',
              padding: '40px',
              textAlign: 'center',
              maxWidth: '350px'
            }}>
              <Glyph name="deal" size={72} />
              <h2 style={{ color: '#111111', marginBottom: '15px', fontSize: '24px' }}>It's a Match!</h2>
              
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '15px',
                background: '#F4F4F2',
                borderRadius: '15px',
                padding: '15px',
                marginBottom: '20px'
              }}>
                <img
                  src={appState.matchedItem.image_url}
                  alt={appState.matchedItem.title}
                  style={{
                    width: '60px',
                    height: '60px',
                    borderRadius: '10px',
                    objectFit: 'cover'
                  }}
                />
                <div style={{ textAlign: 'left', flex: 1 }}>
                  <h4 style={{ margin: '0 0 5px 0', fontSize: '16px', color: '#111111' }}>
                    {appState.matchedItem.title}
                  </h4>
                  <p style={{ margin: 0, fontSize: '14px', color: '#4A4A4A' }}>
                    {appState.matchedItem.seller_name} wants to sell to you!
                  </p>
                </div>
              </div>

              <p style={{ color: '#4A4A4A', marginBottom: '25px', fontSize: '16px' }}>
                You both want to make this deal happen!
              </p>
              
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                <button
                  onClick={() => updateState({ showMatchAnimation: false, matchedItem: null })}
                  style={{
                    background: '#ddd',
                    color: '#4A4A4A',
                    border: 'none',
                    borderRadius: '25px',
                    padding: '12px 20px',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    fontSize: '14px'
                  }}
                >
                  Maybe Later
                </button>
                <button
                  onClick={() => {
                    const newChat = {
                      id: `chat_${appState.matchedItem.id}`,
                      seller_name: appState.matchedItem.seller_name,
                      item_title: appState.matchedItem.title,
                      item_image: appState.matchedItem.image_url,
                      seller_id: appState.matchedItem.seller_id,
                      item_id: appState.matchedItem.id,
                      last_message: `Interested in ${appState.matchedItem.title}`,
                      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                      unread: false,
                      messages: [
                        {
                          id: `initial_${appState.matchedItem.id}`,
                          sender_id: appState.matchedItem.seller_id,
                          sender_name: appState.matchedItem.seller_name,
                          text: `Hi! Thanks for your interest in my ${appState.matchedItem.title}! 😊`,
                          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        }
                      ]
                    };
                    
                    setAppState(prev => {
                      const updatedChats = [newChat, ...prev.chats.filter(chat => chat.id !== newChat.id)];
                      
                      // Save chats to localStorage
                      if (user) {
                        try {
                          const userKey = `swipecity_user_${user.email.replace(/[@+.]/g, '_')}`;
                          localStorage.setItem(`${userKey}_chats`, JSON.stringify(updatedChats));
                          console.log('💾 Saved chats to localStorage after match:', updatedChats.length, 'chats');
                        } catch (error) {
                          console.error('Failed to save chats to localStorage:', error);
                        }
                      }
                      
                      return {
                        ...prev,
                        showMatchAnimation: false,
                        matchedItem: null,
                        showChats: true,
                        activeChat: newChat,
                        chats: updatedChats
                      };
                    });
                  }}
                  style={{
                    background: '#111111',
                    color: 'white',
                    border: 'none',
                    borderRadius: '25px',
                    padding: '12px 25px',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    fontSize: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}
                >
                  <MessageCircle size={16} />
                  Start Messaging
                </button>
              </div>
            </div>
          </div>
        )}

        {appState.toast && (
          <div
            key={appState.toast.id}
            onClick={() => updateState({ toast: null })}
            style={{
              position: 'fixed',
              left: '16px',
              right: '16px',
              top: 'calc(env(safe-area-inset-top) + 16px)',
              background: 'rgba(30, 30, 40, 0.92)',
              color: 'white',
              padding: '12px 16px',
              borderRadius: '12px',
              fontSize: '14px',
              textAlign: 'center',
              zIndex: 3000,
              boxShadow: '0 4px 16px rgba(0,0,0,0.25)'
            }}
          >
            {appState.toast.message}
          </div>
        )}

        {/* Interest Confirmation Modal */}
        {appState.showInterestConfirmation && appState.interestedItem && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}>
            <div style={{
              background: 'white',
              borderRadius: '20px',
              padding: '30px',
              maxWidth: '300px',
              width: '90%',
              textAlign: 'center',
              boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
              animation: 'slideUp 0.3s ease'
            }}>
              <Glyph name="heart" size={64} />
              <h3 style={{ margin: '0 0 10px 0', color: '#111111', fontSize: '18px' }}>
                Interest Sent!
              </h3>
              
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '15px',
                marginBottom: '15px'
              }}>
                <img
                  src={appState.interestedItem.image_url}
                  alt={appState.interestedItem.title}
                  style={{
                    width: '50px',
                    height: '50px',
                    borderRadius: '8px',
                    objectFit: 'cover'
                  }}
                />
                <div style={{ textAlign: 'left', flex: 1 }}>
                  <h4 style={{ margin: '0 0 3px 0', fontSize: '14px', color: '#111111' }}>
                    {appState.interestedItem.title}
                  </h4>
                  <p style={{ margin: 0, fontSize: '12px', color: '#4A4A4A' }}>
                    by {appState.interestedItem.seller_name}
                  </p>
                </div>
              </div>

              <p style={{ color: '#4A4A4A', margin: '0 0 20px 0', fontSize: '14px' }}>
                The seller will review your interest and decide if they want to sell to you!
              </p>
              
              <button
                onClick={closeInterestConfirmation}
                style={{
                  background: '#111111',
                  color: 'white',
                  border: 'none',
                  borderRadius: '12px',
                  padding: '12px 24px',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                Got it!
              </button>
            </div>
          </div>
        )}

        

        {/* Individual Chat Modal */}
        {appState.activeChat && (
            <div style={{
              position: 'fixed',
              top: 'max(0px, env(safe-area-inset-top))',
              left: 0,
              right: 0,
              bottom: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android' 
                ? '75px' // Leave room for bottom nav on Android
                : '60px', // Leave room for bottom nav on iOS
              background: 'white',
              zIndex: 999,
              display: 'flex',
              flexDirection: 'column'
            }}>
            <div style={{
              padding: '15px 20px',
              paddingTop: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
                ? (isDevelopment ? 'max(60px, env(safe-area-inset-top) + 45px)' : 'max(30px, env(safe-area-inset-top) + 15px)') // Extra padding only in development
                : 'max(15px, env(safe-area-inset-top))', // Original iOS padding
              background: '#111111',
              color: 'white',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                <button
                  onClick={() => {
                    console.log('Back button clicked');
                    updateState({ activeChat: null });
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    console.log('Back button touched');
                    updateState({ activeChat: null });
                  }}
                  style={{
                    background: 'rgba(255,255,255,0.2)',
                    border: 'none',
                    borderRadius: '50%',
                    width: '40px',
                    height: '40px',
                    color: 'white',
                    cursor: 'pointer',
                    fontSize: '18px',
                    touchAction: 'manipulation',
                    WebkitTapHighlightColor: 'rgba(255,255,255,0.3)',
                    WebkitTouchCallout: 'none',
                    WebkitUserSelect: 'none',
                    userSelect: 'none',
                    minWidth: '44px',
                    minHeight: '44px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 9999,
                    position: 'relative',
                    pointerEvents: 'auto'
                  }}
                >
                  ←
                </button>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px' }}>
                    {appState.currentMode === 'seller' 
                      ? appState.activeChat.buyer_name 
                      : appState.activeChat.seller_name}
                  </h3>
                  <p style={{ margin: 0, fontSize: '14px', opacity: 0.8 }}>{appState.activeChat.item_title}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Report or block"
                onClick={(e) => { e.stopPropagation(); updateState({ showSafetySheet: true }); }}
                style={{ marginLeft: 'auto', marginRight: '8px', background: 'transparent', border: '2px solid rgba(255,255,255,0.5)', borderRadius: '20px', minHeight: '40px', padding: '0 12px', color: 'white', fontSize: '13px', fontWeight: 800, cursor: 'pointer' }}
              >
                Report / Block
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  console.log('Close chat button clicked');
                  updateState({ showChats: false, activeChat: null });
                }}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  console.log('Close chat button touched');
                  updateState({ showChats: false, activeChat: null });
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '40px',
                  height: '40px',
                  color: 'white',
                  cursor: 'pointer',
                  fontSize: '18px',
                  touchAction: 'manipulation',
                  WebkitTapHighlightColor: 'rgba(255,255,255,0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 1002
                }}
              >
                ×
              </button>
            </div>

            <div style={{
              flex: 1,
              overflow: 'auto',
              padding: '20px',
              background: '#F4F4F2'
            }}>
              {appState.activeChat && appState.activeChat.messages && appState.activeChat.messages.map(message => (
                <div
                  key={message.id}
                  style={{
                    marginBottom: '15px',
                    display: 'flex',
                    justifyContent: message.sender_id === myUid ? 'flex-end' : 'flex-start'
                  }}
                >
                  <div style={{
                    maxWidth: '70%',
                    padding: '12px 16px',
                    borderRadius: '18px',
                    background: message.sender_id === myUid ? '#111111' : '#FFFFFF',
                    color: message.sender_id === myUid ? 'white' : '#111111',
                    border: message.sender_id === myUid ? '2px solid #111111' : '2px solid #E2E2E2',
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word',
                    whiteSpace: 'pre-wrap'
                  }}>
                    <p style={{ margin: '0 0 5px 0', fontSize: '14px' }}>{message.text}</p>
                    <span style={{ 
                      fontSize: '12px', 
                      opacity: 0.7,
                      display: 'block',
                      textAlign: 'right'
                    }}>
                      {message.timestamp}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div style={{
              padding: '15px 20px',
              paddingBottom: 'max(15px, env(safe-area-inset-bottom))',
              background: 'white',
              borderTop: '1px solid #eee',
              display: 'flex',
              gap: '10px',
              alignItems: 'center'
            }}>
              <input
                type="text"
                placeholder="Type a message..."
                value={appState.newMessage}
                onChange={(e) => updateState({ newMessage: e.target.value })}
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    sendMessage(appState.newMessage);
                  }
                }}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  borderRadius: '25px',
                  border: '1px solid #ddd',
                  fontSize: '16px',
                  outline: 'none'
                }}
              />
              <button
                onClick={() => {
                  sendMessage(appState.newMessage);
                }}
                disabled={!appState.newMessage.trim()}
                style={{
                  background: appState.newMessage.trim() ? '#111111' : '#ddd',
                  color: 'white',
                  border: 'none',
                  borderRadius: '50%',
                  width: '45px',
                  height: '45px',
                  cursor: appState.newMessage.trim() ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ➤
              </button>
            </div>
          </div>
        )}

        {/* Settings Modal */}
        {appState.showSettings && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}>
            <div style={{
              background: 'white',
              borderRadius: '20px',
              width: '90%',
              maxWidth: '500px',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}>
              {/* Scrollable Content Area */}
              <div style={{
                padding: '30px 30px 20px 30px',
                overflow: 'auto',
                flex: 1
              }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px' }}>
                <h2 style={{ margin: 0, fontSize: '22px', color: '#111111', fontWeight: '700' }}>
                  Your Preferences
                </h2>
                <button
                  onClick={() => updateState({ showSettings: false })}
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: '24px',
                    cursor: 'pointer',
                    color: '#4A4A4A'
                  }}
                >
                  ×
                </button>
              </div>
              
              {/* Search Keywords Section */}
              <div style={{ marginBottom: '30px' }}>
                <h3 style={{ marginBottom: '10px', fontSize: '16px', color: '#111111', fontWeight: '600' }}>
                  What are you shopping for?
                </h3>
                <input
                  type="text"
                  placeholder="e.g., vintage furniture, gaming setup, workout gear"
                  value={appState.searchKeywords}
                  onChange={(e) => updateState({ searchKeywords: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '15px',
                    borderRadius: '12px',
                    border: '2px solid #e1e8ff',
                    fontSize: '16px',
                    outline: 'none',
                    background: '#F4F4F2',
                    boxSizing: 'border-box'
                  }}
                />
                {appState.searchKeywords && (
                  <p style={{
                    fontSize: '13px',
                    color: '#111111',
                    marginTop: '8px',
                    fontStyle: 'italic'
                  }}>
                    We'll prioritize "{appState.searchKeywords}" in your feed
                  </p>
                )}
              </div>

              {/* Categories Section */}
              <div style={{ marginBottom: '30px' }}>
                <h3 style={{ marginBottom: '10px', fontSize: '16px', color: '#111111', fontWeight: '600' }}>
                  Your Interested Categories
                </h3>
                <p style={{ fontSize: '13px', color: '#4A4A4A', marginBottom: '15px' }}>
                  Select categories to see items you're interested in
                </p>
                {(() => {
                  const shoppingCategories = [
                    { id: 'electronics', label: 'Electronics' },
                    { id: 'clothing', label: 'Clothing' },
                    { id: 'shoes', label: 'Shoes' },
                    { id: 'home', label: 'Home & Garden' },
                    { id: 'sports', label: 'Sports & Outdoors' },
                    { id: 'books', label: 'Books' },
                    { id: 'toys', label: 'Toys & Games' },
                    { id: 'beauty', label: 'Beauty & Health' },
                    { id: 'automotive', label: 'Automotive' },
                    { id: 'jewelry', label: 'Jewelry' },
                    { id: 'baby', label: 'Baby & Kids' },
                    { id: 'tools', label: 'Tools & DIY' },
                    { id: 'music', label: 'Music' },
                    { id: 'art', label: 'Art & Crafts' },
                    { id: 'furniture', label: 'Furniture' },
                    { id: 'vintage', label: 'Vintage' }
                  ];
                  const selectedCategories = appState.selectedShoppingCategories || [];

                  return (
                    <>
                      {selectedCategories.length > 0 && (
                        <div style={{
                          marginBottom: '12px',
                          padding: '10px',
                          background: '#F4F4F2',
                          borderRadius: '8px',
                          border: '1px solid #e1e8ff'
                        }}>
                          <div style={{ fontSize: '12px', marginBottom: '6px', color: '#111111', fontWeight: 'bold' }}>
                            Selected ({selectedCategories.length}):
                          </div>
                          <div style={{ fontSize: '11px', color: '#4A4A4A', lineHeight: '1.4' }}>
                            {selectedCategories.map(cat => {
                              const category = shoppingCategories.find(c => c.id === cat);
                              return category ? category.label : '';
                            }).join(', ')}
                          </div>
                        </div>
                      )}
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '8px',
                        maxHeight: '240px',
                        overflowY: 'auto',
                        padding: '5px'
                      }}>
                        {shoppingCategories.map((category) => {
                          const isSelected = selectedCategories.includes(category.id);
                          return (
                            <button
                              key={category.id}
                              onClick={() => {
                                const newCategories = isSelected
                                  ? selectedCategories.filter(c => c !== category.id)
                                  : [...selectedCategories, category.id];
                                updateState({ selectedShoppingCategories: newCategories });
                              }}
                              style={{
                                padding: '10px 6px',
                                borderRadius: '8px',
                                border: isSelected ? '2px solid #111111' : '2px solid #e1e8ff',
                                background: isSelected ? 'rgba(255,194,14,0.15)' : 'white',
                                color: isSelected ? '#111111' : '#111111',
                                fontSize: '11px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                textAlign: 'center',
                                transition: 'all 0.2s ease',
                                fontWeight: isSelected ? 'bold' : 'normal',
                                minHeight: '44px'
                              }}
                            >
                              {category.label}
                              {isSelected && (
                                <span style={{ marginLeft: '4px' }}>✓</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Budget Range Section */}
              <div style={{ marginBottom: '30px' }}>
                <h3 style={{ marginBottom: '15px', fontSize: '16px', color: '#111111', fontWeight: '600' }}>
                  Your Budget Range
                </h3>
                <div style={{ 
                  background: '#F4F4F2', 
                  borderRadius: '15px', 
                  padding: '20px', 
                  border: '2px solid #e1e8ff'
                }}>
                  <div style={{ fontSize: '20px', fontWeight: 'bold', marginBottom: '15px', textAlign: 'center', color: '#111111' }}>
                    ${appState.minPrice} - ${appState.maxPrice}
                  </div>
                  
                  <div style={{ marginBottom: '15px' }}>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: '#4A4A4A' }}>
                      Minimum: ${appState.minPrice}
                    </label>
                    <input
                      type="range"
                      min="5"
                      max="1000"
                      value={appState.minPrice}
                      onChange={(e) => {
                        const newMin = parseInt(e.target.value);
                        updateState({ 
                          minPrice: newMin,
                          maxPrice: Math.max(newMin + 10, appState.maxPrice)
                        });
                      }}
                      style={{
                        width: '100%',
                        height: '20px',
                        borderRadius: '10px',
                        background: '#E2E2E2',
                        outline: 'none',
                        cursor: 'pointer',
                        WebkitAppearance: 'none',
                        MozAppearance: 'none',
                        appearance: 'none'
                      }}
                    />
                  </div>
                  
                  <div style={{ marginBottom: '15px' }}>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: '#4A4A4A' }}>
                      Maximum: ${appState.maxPrice}
                    </label>
                    <input
                      type="range"
                      min="10"
                      max="2000"
                      value={appState.maxPrice}
                      onChange={(e) => {
                        const newMax = parseInt(e.target.value);
                        updateState({ 
                          maxPrice: newMax,
                          minPrice: Math.min(appState.minPrice, newMax - 10)
                        });
                      }}
                      style={{
                        width: '100%',
                        height: '20px',
                        borderRadius: '10px',
                        background: '#E2E2E2',
                        outline: 'none',
                        cursor: 'pointer',
                        WebkitAppearance: 'none',
                        MozAppearance: 'none',
                        appearance: 'none'
                      }}
                    />
                  </div>
                  
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    {[
                      { min: 10, max: 50, label: 'Under $50' },
                      { min: 25, max: 200, label: '$25-200' },
                      { min: 100, max: 500, label: '$100-500' },
                      { min: 200, max: 1000, label: '$200+' }
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        onClick={() => updateState({ minPrice: preset.min, maxPrice: preset.max })}
                        style={{
                          background: '#111111',
                          color: 'white',
                          border: 'none',
                          borderRadius: '12px',
                          padding: '6px 10px',
                          fontSize: '11px',
                          cursor: 'pointer',
                          fontWeight: '500'
                        }}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Cities Section */}
              <div style={{ marginBottom: '30px' }}>
                <h3 style={{ marginBottom: '5px', fontSize: '16px', color: '#111111', fontWeight: '600' }}>
                  Cities I Shop In
                </h3>
                <p style={{ margin: '0 0 15px 0', fontSize: '12px', color: '#4A4A4A' }}>
                  {(!appState.selectedCities || appState.selectedCities.length === 0)
                    ? 'Showing all cities. Tap cities to shop only those.'
                    : `Showing ${appState.selectedCities.length} ${appState.selectedCities.length === 1 ? 'city' : 'cities'}, plus anything within ${NEARBY_MILES} miles.`}
                </p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {SUPPORTED_CITIES.map((city) => {
                    const selected = (appState.selectedCities || []).includes(city);
                    return (
                      <button
                        key={city}
                        onClick={() => {
                          const set = appState.selectedCities || [];
                          const next = selected ? set.filter(c => c !== city) : [...set, city];
                          updateState({ selectedCities: next });
                        }}
                        style={{
                          background: selected ? '#111111' : '#f5f5f5',
                          color: selected ? 'white' : '#111111',
                          border: '2px solid ' + (selected ? '#111111' : '#ddd'),
                          borderRadius: '15px',
                          padding: '8px 12px',
                          fontSize: '12px',
                          cursor: 'pointer',
                          fontWeight: '500'
                        }}
                      >
                        {city}
                      </button>
                    );
                  })}
                </div>
                {appState.selectedCities && appState.selectedCities.length > 0 && (
                  <button
                    onClick={() => updateState({ selectedCities: [] })}
                    style={{
                      marginTop: '12px',
                      background: 'transparent',
                      color: '#111111',
                      border: 'none',
                      fontSize: '13px',
                      cursor: 'pointer',
                      fontWeight: '600',
                      padding: 0
                    }}
                  >
                    Clear — show all cities
                  </button>
                )}
              </div>

              {/* Condition Preference Section */}
              <div style={{ marginBottom: '30px' }}>
                <h3 style={{ marginBottom: '15px', fontSize: '16px', color: '#111111', fontWeight: '600' }}>
                  Item Condition Preference
                </h3>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {[
                    { value: 'new', label: 'New only' },
                    { value: 'like-new', label: 'Like new' },
                    { value: 'good', label: 'Good condition' },
                    { value: 'any', label: 'Any condition' }
                  ].map((condition) => (
                    <button
                      key={condition.value}
                      onClick={() => updateState({ conditionPreference: condition.value })}
                      style={{
                        background: appState.conditionPreference === condition.value ? '#111111' : '#f5f5f5',
                        color: appState.conditionPreference === condition.value ? 'white' : '#111111',
                        border: '2px solid ' + (appState.conditionPreference === condition.value ? '#111111' : '#ddd'),
                        borderRadius: '12px',
                        padding: '10px 15px',
                        fontSize: '13px',
                        cursor: 'pointer',
                        fontWeight: '500'
                      }}
                    >
                      {condition.label}
                    </button>
                  ))}
                </div>
              </div>

              </div>

              {/* Fixed Action Buttons Area */}
              <div style={{
                padding: '15px 30px 25px 30px',
                borderTop: '1px solid #f0f0f0',
                background: 'white',
                borderRadius: '0 0 20px 20px'
              }}>
                {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  onClick={() => updateState({ showSettings: false })}
                  style={{
                    flex: 1,
                    background: '#f5f5f5',
                    color: '#4A4A4A',
                    border: '2px solid #ddd',
                    borderRadius: '15px',
                    padding: '15px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    fontSize: '14px'
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    // Save the new preferences
                    const updatedUser = {
                      ...user,
                      preferences: {
                        ...user.preferences,
                        searchKeywords: appState.searchKeywords,
                        categories: appState.selectedShoppingCategories,
                        minPrice: appState.minPrice,
                        maxPrice: appState.maxPrice,
                        cities: appState.selectedCities,
                        conditionPreference: appState.conditionPreference
                      }
                    };
                    setGlobalUser(updatedUser);
                    updateState({ showSettings: false });
                    if (user?.uid) {
                      savePreferences(updatedUser.preferences).then(r => {
                        if (r && r.success === false) alert("Your preferences didn't save. Please try again.");
                      });
                    }
                  }}
                  style={{
                    flex: 2,
                    background: '#111111',
                    color: 'white',
                    border: 'none',
                    borderRadius: '15px',
                    padding: '15px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    fontSize: '14px',
                    boxShadow: '0 4px 15px rgba(17,17,17,0.3)'
                  }}
                >
                  Save Preferences
                </button>
              </div>
              </div>
            </div>
          </div>
        )}

        {/* Swipe Tutorial Modal */}
        {appState.showSwipeTutorial && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px'
          }}>
            <div style={{
              background: 'white',
              borderRadius: '20px',
              padding: '30px 25px',
              maxWidth: '400px',
              width: '100%',
              textAlign: 'center',
              position: 'relative'
            }}>
              {/* Close Button */}
              <button
                onClick={hideSwipeTutorial}
                style={{
                  position: 'absolute',
                  top: '15px',
                  right: '15px',
                  background: 'rgba(0,0,0,0.1)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '30px',
                  height: '30px',
                  cursor: 'pointer',
                  fontSize: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ✕
              </button>
              
              {/* Tutorial Content */}
              <Glyph name="wave" size={64} />
              <h2 style={{ 
                marginBottom: '25px', 
                fontSize: '24px', 
                fontWeight: '700',
                color: '#111111'
              }}>
                How to Use SwipeCity
              </h2>
              
              <div style={{ textAlign: 'left', marginBottom: '25px' }}>
                <div style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  marginBottom: '15px',
                  padding: '15px',
                  background: '#F4F4F2',
                  borderRadius: '12px'
                }}>
                  <div aria-hidden="true" style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#111111', marginRight: '14px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg></div>
                  <div>
                    <strong>Swipe Left (Pass)</strong><br/>
                    <span style={{ color: '#4A4A4A', fontSize: '14px' }}>Not interested in this item</span>
                  </div>
                </div>
                
                <div style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  marginBottom: '15px',
                  padding: '15px',
                  background: '#F4F4F2',
                  borderRadius: '12px'
                }}>
                  <div aria-hidden="true" style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#111111', marginRight: '14px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg></div>
                  <div>
                    <strong>Swipe Right (Like)</strong><br/>
                    <span style={{ color: '#4A4A4A', fontSize: '14px' }}>Show interest in this item</span>
                  </div>
                </div>
                
                <div style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  marginBottom: '15px',
                  padding: '15px',
                  background: '#F4F4F2',
                  borderRadius: '12px'
                }}>
                  <div aria-hidden="true" style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#FFC20E', border: '2px solid #111111', boxSizing: 'border-box', marginRight: '14px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg></div>
                  <div>
                    <strong>Save for Later</strong><br/>
                    <span style={{ color: '#4A4A4A', fontSize: '14px' }}>Tap the button to save items you want to consider</span>
                  </div>
                </div>
              </div>
              
              <p style={{ 
                color: '#4A4A4A', 
                fontSize: '14px', 
                marginBottom: '25px',
                fontStyle: 'italic'
              }}>
                Watch for "LIKE" and "PASS" indicators as you swipe!
              </p>
              
              <button
                onClick={hideSwipeTutorial}
                style={{
                  background: '#111111',
                  color: 'white',
                  border: 'none',
                  borderRadius: '25px',
                  padding: '15px 30px',
                  fontSize: '16px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                Got it! Let's start swiping
              </button>
            </div>
          </div>
        )}

        {/* Overlay for profile panel */}
        {appState.showProfile && (
          <div
            style={{
              position: 'fixed',
              top: 'max(0px, env(safe-area-inset-top))',
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(0,0,0,0.5)',
              zIndex: 999
            }}
            onClick={() => updateState({ showProfile: false })}
          />
        )}

        {/* Daily Limit Modal */}
        {appState.showLimitModal && appState.limitModalType === 'swipes' && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000
          }}>
            <div style={{
              background: 'white',
              borderRadius: '20px',
              padding: '40px',
              textAlign: 'center',
              maxWidth: '300px'
            }}>
              <div style={{ fontSize: '40px', marginBottom: '20px' }}>⏰</div>
              <h2 style={{ color: '#B54708', marginBottom: '15px' }}>Daily Limit Reached!</h2>
              <p style={{ color: '#4A4A4A', marginBottom: '20px' }}>
                You've used all {appState.maxDailySwipes} interests for today. Come back tomorrow for more!
              </p>
              <button
                onClick={() => updateState({ showLimitModal: false })}
                style={{
                  background: '#B54708',
                  color: 'white',
                  border: 'none',
                  borderRadius: '25px',
                  padding: '12px 25px',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                Got it
              </button>
            </div>
          </div>
        )}

        {/* Profile backdrop for closing */}
        {appState.showProfile && (
          <div 
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(0,0,0,0.5)',
              zIndex: 999
            }}
            onClick={() => updateState({ showProfile: false })}
          />
        )}
      </div>
      ) : (
    <div style={{
      minHeight: '100vh',
      background: T.ground,
      fontFamily: T.font,
      display: 'flex',
      flexDirection: 'column',
      position: 'relative',
      overflow: 'hidden',
      paddingTop: 'env(safe-area-inset-top)',
      paddingBottom: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
        ? '140px' // More space for Android (nav bar + bottom nav)
        : '100px' // iOS space for bottom navigation
    }}>

      {/* Seller Content */}
      {!appState.showAddItem ? (
        appState.showMyListings ? (
          /* My Listings View */
          <div style={{
            flex: 1,
            padding: '20px',
            background: '#F4F4F2',
            margin: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
              ? '40px 15px 5px 15px' // More top margin on Android to move down
              : '5px 15px', // Original iOS margin
            borderRadius: '20px',
            maxWidth: '600px',
            alignSelf: 'center',
            width: '100%',
            boxSizing: 'border-box',
            border: '1px solid #e9ecef',
            overflowY: 'auto',
            maxHeight: 'calc(100vh - 160px)' // Ensure scrolling within viewport
          }}>
            <div style={{ display: 'flex', gap: '15px', marginBottom: '20px', justifyContent: 'center' }}>
              <button
                onClick={() => updateState({ showMyListings: false, showAddItem: false })}
                style={{
                  background: !appState.showMyListings ? '#111111' : 'rgba(255,255,255,0.3)',
                  color: !appState.showMyListings ? 'white' : '#111111',
                  border: 'none',
                  borderRadius: '15px',
                  padding: '10px 20px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold'
                }}
              >
                Sell Items
              </button>
              <button
                onClick={() => updateState({ showMyListings: true, showAddItem: false })}
                style={{
                  background: appState.showMyListings ? '#111111' : 'rgba(255,255,255,0.3)',
                  color: appState.showMyListings ? 'white' : '#111111',
                  border: 'none',
                  borderRadius: '15px',
                  padding: '10px 20px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 'bold'
                }}
              >
                My Listings ({appState.userListings?.length || 0}){pendingIncomingCount > 0 ? ` · ${pendingIncomingCount} new` : ''}
              </button>
            </div>

            <h2 style={{ margin: '0 0 20px 0', color: '#111111', fontSize: '24px' }}>My Listings</h2>
            
{appState.userListings && appState.userListings.length > 0 ? (
  <div style={{
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
    gap: '15px'
  }}>
    {appState.userListings.map((listing) => (
      <div 
        key={listing.id} 
        onClick={() => handleEditListing(listing)}
        style={{
          border: '1px solid #ddd',
          borderRadius: '12px',
          overflow: 'hidden',
          background: 'white',
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
          cursor: 'pointer',
          transition: 'all 0.2s ease',
          position: 'relative'
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-2px)';
          e.currentTarget.style.boxShadow = '0 4px 15px rgba(0,0,0,0.15)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)';
          e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)';
        }}
      >
        <div style={{
          position: 'absolute',
          top: '8px',
          right: '8px',
          background: 'rgba(0,0,0,0.7)',
          color: 'white',
          padding: '4px 8px',
          borderRadius: '6px',
          fontSize: '10px',
          fontWeight: 'bold',
          zIndex: 1
        }}>
          EDIT
        </div>
        
        <img
          src={listing.images && listing.images[0] ? listing.images[0].url : 'https://images.unsplash.com/photo-1556906781-9a412961c28c?w=400&h=400&fit=crop'}
          alt={listing.title}
          style={{
            width: '100%',
            height: '150px',
            objectFit: 'cover'
          }}
        />
        <div style={{ padding: '15px' }}>
          <h3 style={{ 
            margin: '0 0 8px 0', 
            fontSize: '16px', 
            color: '#111111',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap'
          }}>
            {listing.title}
          </h3>
          <p style={{ 
            margin: '0 0 8px 0', 
            fontSize: '18px', 
            fontWeight: 'bold', 
            color: '#111111' 
          }}>
            ${listing.price}
          </p>
          <p style={{ 
            margin: '0 0 8px 0', 
            fontSize: '14px', 
            color: '#4A4A4A' 
          }}>
            {({ new: 'New', 'like-new': 'Like new', good: 'Good', fair: 'Fair' })[listing.condition] || listing.condition}
          </p>
          <div style={{
            background: listing.status === 'sold' ? '#FFC20E' : '#111111',
            color: listing.status === 'sold' ? '#111111' : 'white',
            padding: '4px 8px',
            borderRadius: '6px',
            fontSize: '12px',
            fontWeight: 'bold',
            display: 'inline-block'
          }}>
            {listing.status === 'sold' ? 'Sold' : 'Active'}
          </div>
          
          {/* Show buyer interests for this listing */}
          {(() => {
            const listingInterests = appState.buyerInterests?.filter(interest => 
              interest.itemId === listing.id && interest.status === 'pending'
            ) || [];

            if (listingInterests.length > 0) {
              return (
                <div style={{
                  marginTop: '15px',
                  padding: '12px',
                  background: '#F4F4F2',
                  borderRadius: '10px',
                  border: '2px solid #111111',
                  boxShadow: '0 2px 8px rgba(255,194,14,0.2)'
                }}>
                  <div style={{
                    fontSize: '14px',
                    color: '#111111',
                    fontWeight: 'bold',
                    marginBottom: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}>
                    <span style={{ fontSize: '16px' }}>💫</span>
                    <span>{listingInterests.length} Interested Buyer{listingInterests.length !== 1 ? 's' : ''}</span>
                  </div>
                  <div style={{
                    maxHeight: '400px', // Increased height for better viewing
                    overflowY: 'auto',
                    gap: '10px',
                    display: 'flex',
                    flexDirection: 'column',
                    scrollbarWidth: 'thin', // Firefox
                    scrollbarColor: '#111111 transparent', // Firefox
                    paddingRight: '5px'
                  }}>
                    {listingInterests.map((interest, index) => {
                    const buyer = appState.users[interest.buyerId];
                    return (
                      <div 
                        key={interest.id} 
                        onClick={(e) => {
                          e.stopPropagation(); // Prevent event from bubbling up to parent listing card
                          // Navigate to buyer profile
                          if (buyer) {
                            alert(`Buyer Profile:\n\nName: ${buyer.name || interest.buyerName}\nRating: ${buyer.rating || 'N/A'}/5\nTotal Purchases: ${buyer.totalPurchases || 0}\nResponse Time: ${buyer.responseTime || 'N/A'}\nLocation: ${buyer.location || 'N/A'}\n\nBio: ${buyer.bio || 'No bio available'}\n\nMember since: ${new Date(buyer.created_at || Date.now()).toLocaleDateString()}`);
                          }
                        }}
                        style={{
                          background: '#ffffff',
                          border: '1px solid #d0d8ff',
                          borderRadius: '8px',
                          padding: '12px',
                          cursor: 'pointer',
                          transition: 'all 0.2s ease',
                          ':hover': {
                            transform: 'translateY(-1px)',
                            boxShadow: '0 3px 10px rgba(255,194,14,0.25)'
                          }
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-1px)';
                          e.currentTarget.style.boxShadow = '0 3px 10px rgba(255,194,14,0.25)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)';
                          e.currentTarget.style.boxShadow = 'none';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                          <img
                            src={buyer?.avatar || interest.buyerAvatar}
                            alt={interest.buyerName}
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: '2px solid #e0e7ff'
                            }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                              <span style={{ fontSize: '14px', fontWeight: '600', color: '#111111' }}>
                                {interest.buyerName}
                              </span>
                              {buyer?.verified && (
                                <span style={{ color: '#111111', fontSize: '12px' }} title="Verified Buyer">✓</span>
                              )}
                            </div>
                            {buyer && buyer.location && (
                              <div style={{ fontSize: '11px', color: '#6B6B6B', marginTop: '2px' }}>
                                {buyer.location}
                              </div>
                            )}
                          </div>
                        </div>
                        
                        {buyer && (
                          <div style={{ marginTop: '8px', marginBottom: '8px' }}>
                            {/* Buyer Stats */}
                            <div style={{ 
                              display: 'flex', 
                              gap: '10px', 
                              marginBottom: '8px',
                              fontSize: '12px',
                              color: '#555'
                            }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                <span style={{ fontWeight: 700, color: '#111111' }}>{buyer.rating}/5</span>
                                <span style={{ color: '#6B6B6B' }}>({buyer.reviewCount})</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                <span>{buyer.totalPurchases} buys</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                <span>Replies in {buyer.responseTime}</span>
                              </div>
                            </div>
                            
                            {/* Brief Description */}
                            {buyer.bio && (
                              <div style={{
                                fontSize: '11px',
                                color: '#4A4A4A',
                                fontStyle: 'italic',
                                marginBottom: '6px',
                                padding: '6px',
                                background: '#f5f7ff',
                                borderRadius: '4px',
                                borderLeft: '3px solid #111111'
                              }}>
                                "{buyer.bio.substring(0, 100)}{buyer.bio.length > 100 ? '...' : ''}"
                              </div>
                            )}
                            
                            {(() => {
                              // Algorithm-based badges for buyers
                              const buyerBadges = [];
                              
                              // VERIFIED badge: Basic verification (phone + email)
                              if (buyer.phoneVerified && buyer.emailVerified) {
                                buyerBadges.push('verified');
                              }
                              
                              // RELIABLE badge: Good rating (4.0+) + decent purchases (10+)
                              if (buyer.rating >= 4.0 && buyer.totalPurchases >= 10) {
                                buyerBadges.push('reliable-buyer');
                              }
                              
                              // FAST badge: Quick response time (under 2 hours)
                              const buyerRt = buyer.responseTime || '';
                              const responseHours = parseFloat(buyerRt.replace(/[^0-9.]/g, ''));
                              const responseUnit = buyerRt.includes('m') ? 'minutes' : 'hours';
                              const actualHours = responseUnit === 'minutes' ? responseHours / 60 : responseHours;
                              if (actualHours <= 2) {
                                buyerBadges.push('fast-responder');
                              }
                              
                              return buyerBadges.length > 0 ? (
                                <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap' }}>
                                  {buyerBadges.map(badge => (
                                    <span
                                      key={badge}
                                      style={{
                                        background: badge === 'verified' ? '#111111' : 
                                                  badge === 'reliable-buyer' ? '#2196F3' :
                                                  badge === 'fast-responder' ? '#9C27B0' : '#4A4A4A',
                                        color: 'white',
                                        padding: '2px 4px',
                                        borderRadius: '3px',
                                        fontSize: '7px',
                                        fontWeight: 'bold'
                                      }}
                                    >
                                      {badge === 'verified' ? 'Verified' :
                                       badge === 'reliable-buyer' ? 'Reliable' :
                                       badge === 'fast-responder' ? 'Fast replies' :
                                       badge.toUpperCase()}
                                    </span>
                                  ))}
                                </div>
                              ) : null;
                            })()}
                          </div>
                        )}
                        
                        <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleApproveInterest(interest);
                            }}
                            style={{
                              flex: 1,
                              background: '#111111',
                              color: 'white',
                              border: 'none',
                              borderRadius: '6px',
                              padding: '10px 15px',
                              fontSize: '13px',
                              cursor: 'pointer',
                              fontWeight: 'bold',
                              transition: 'all 0.2s ease',
                              boxShadow: '0 2px 4px rgba(17,17,17,0.15)'
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'scale(1.02)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'scale(1)';
                            }}
                          >
                            ✓ Accept
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRejectInterest(interest);
                            }}
                            style={{
                              flex: 1,
                              background: '#D92D20',
                              color: 'white',
                              border: 'none',
                              borderRadius: '6px',
                              padding: '10px 15px',
                              fontSize: '13px',
                              cursor: 'pointer',
                              fontWeight: 'bold',
                              transition: 'all 0.2s ease',
                              boxShadow: '0 2px 4px rgba(244, 67, 54, 0.2)'
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'scale(1.02)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'scale(1)';
                            }}
                          >
                            ✗ Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </div>
              );
            }
            return null;
          })()}
          
          {listing.updated_at && (
            <div style={{
              fontSize: '10px',
              color: '#6B6B6B',
              marginTop: '8px'
            }}>
              Updated: {new Date(listing.updated_at).toLocaleDateString()}
            </div>
          )}
        </div>
      </div>
    ))}
  </div>
) : (
  <div style={{ textAlign: 'center', padding: '40px', color: '#4A4A4A' }}>
    <h3>No listings yet</h3>
    <p>Click "Sell Items" to create your first listing!</p>
  </div>
)}
          </div>
        ) : (
          /* Sell Items View */
          <div style={{
            flex: 1,
            display: 'flex',
            alignItems: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
              ? 'center' // Center vertically on Android  
              : 'flex-start', // Keep higher on iOS
            justifyContent: 'center',
            padding: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
              ? '40px 15px 25px 15px' // More top padding on Android to move card down
              : '15px 15px 25px 15px', // Original iOS padding
            minHeight: 'calc(100vh - 170px)'
          }}>
            <div style={{
              textAlign: 'center',
              color: T.ink,
              background: T.paper,
              border: `2px solid ${T.ink}`,
              borderRadius: '20px',
              overflow: 'hidden',
              padding: '0 0 32px 0',
              width: '100%',
              maxWidth: '500px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-start',
              alignItems: 'center',
            }}>
              <div style={{ alignSelf: 'stretch', background: T.ink, padding: '14px 16px', display: 'flex', gap: '8px', marginBottom: '28px', justifyContent: 'center' }}>
                <button
                  onClick={() => updateState({ showMyListings: false, showAddItem: false })}
                  style={{
                    background: !appState.showMyListings ? T.yellow : 'transparent',
                    color: !appState.showMyListings ? T.ink : T.paper,
                    border: !appState.showMyListings ? 'none' : '1px solid #555555',
                    borderRadius: '999px',
                    minHeight: '40px',
                    padding: '0 16px',
                    fontFamily: T.font,
                    cursor: 'pointer',
                    fontSize: '14px',
                    fontWeight: 'bold',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Sell items
                </button>
                <button
                  onClick={() => updateState({ showMyListings: true, showAddItem: false })}
                  style={{
                    background: appState.showMyListings ? T.yellow : 'transparent',
                    color: appState.showMyListings ? T.ink : T.paper,
                    border: appState.showMyListings ? 'none' : '1px solid #555555',
                    borderRadius: '999px',
                    minHeight: '40px',
                    padding: '0 16px',
                    fontFamily: T.font,
                    cursor: 'pointer',
                    fontSize: '14px',
                    fontWeight: 'bold',
                    transition: 'all 0.2s ease'
                  }}
                >
                  My listings ({appState.userListings?.length || 0}){pendingIncomingCount > 0 ? ` · ${pendingIncomingCount} new` : ''}
                </button>
              </div>
              
              <div aria-hidden="true" style={{ width: '64px', height: '64px', borderRadius: '50%', background: T.yellow, border: `2px solid ${T.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '18px' }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={T.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
              </div>
              <h2 style={{ margin: '0 0 10px', fontSize: '28px', fontWeight: 800, letterSpacing: '-0.6px' }}>Sell your stuff</h2>
              <p style={{ margin: '0 0 24px', padding: '0 24px', fontSize: '16px', lineHeight: 1.5, color: T.muted, maxWidth: '320px' }}>
                List your items and let buyers discover them through our addictive swipe interface.
              </p>
              <button
                onClick={() => updateState(user?.uid ? { showAddItem: true } : { showAuthModal: true })}
                style={{
                  background: T.yellow,
                  color: T.ink,
                  border: `2px solid ${T.ink}`,
                  borderRadius: '999px',
                  minHeight: '56px',
                  padding: '0 32px',
                  fontSize: '17px',
                  fontWeight: 900,
                  fontFamily: T.font,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  margin: '0 auto',
                  transition: 'all 0.3s ease',
                  transform: 'scale(1)'
                }}
                onMouseDown={(e) => e.target.style.transform = 'scale(0.95)'}
                onMouseUp={(e) => e.target.style.transform = 'scale(1)'}
              >
                List an item
              </button>
            </div>
          </div>
        )
      ) : (
        /* Add Item Form */
      <div style={{
  flex: 1,
  padding: '0 20px 20px',
  background: T.paper,
  border: `2px solid ${T.ink}`,
  fontFamily: T.font,
  color: T.ink,
  margin: '16px',
  borderRadius: '20px',
  maxWidth: '500px',
  alignSelf: 'center',
  width: '100%',
  boxSizing: 'border-box',
  maxHeight: 'calc(100vh - 100px)',
  overflowY: 'auto',
  WebkitOverflowScrolling: 'touch',
  position: 'relative',
  zIndex: 1000
}}>
          <div style={{ position: 'sticky', top: 0, zIndex: 2, margin: '0 -20px 20px', background: T.ink, color: T.paper, padding: '12px 12px 12px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800, letterSpacing: '-0.4px' }}>Sell an item</h2>
            <button
              onClick={() => updateState({ showAddItem: false, selectedImages: [], newItemTitle: '', newItemPrice: '', newItemDescription: '', newItemCondition: '', newItemCategory: '', aiPriceHint: '', newItemCity: '' })}
              aria-label="Close"
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '50%',
                background: T.inkSoft,
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.paper} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>

          {/* Photo Upload Section */}
          <div style={{ marginBottom: '25px' }}>
            <h3 style={{ margin: '0 0 4px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>Photos <span style={{ fontWeight: 600, color: T.muted, textTransform: 'none', letterSpacing: 0 }}>up to 4</span></h3>
            <p style={{ color: T.muted, fontSize: '13px', margin: '0 0 12px' }}>
              Take a photo or choose from your library. The first photo is the main image.
            </p>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: '10px',
              marginBottom: '15px'
            }}>
              {appState.selectedImages && appState.selectedImages.map((image, index) => (
                <div key={index} style={{
                  position: 'relative',
                  aspectRatio: '1/1',
                  borderRadius: '12px',
                  border: `2px solid ${T.ink}`,
                  overflow: 'hidden',
                  background: T.photo
                }}>
                  <img
                    src={image.url}
                    alt={`Upload ${index + 1}`}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover'
                    }}
                  />
                  {/* Set as Primary button for all photos */}
                  <button
                    onClick={() => {
                      // Move this photo to the front
                      const newImages = [...appState.selectedImages];
                      const [movedImage] = newImages.splice(index, 1);
                      newImages.unshift(movedImage);
                      updateState({ selectedImages: newImages });
                    }}
                    style={{
                      position: 'absolute',
                      bottom: '5px',
                      left: '5px',
                      background: index === 0 ? T.yellow : T.ink,
                      color: index === 0 ? T.ink : T.paper,
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      cursor: 'pointer',
                      fontSize: '10px',
                      fontWeight: 800,
                      fontFamily: T.font,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    {index === 0 ? 'COVER' : 'Make cover'}
                  </button>
                  
                  <button
                    onClick={() => {
                      if (window.confirm('Remove this photo?')) {
                        const newImages = appState.selectedImages.filter((_, i) => i !== index);
                        updateState({ selectedImages: newImages });
                      }
                    }}
                    style={{
                      position: 'absolute',
                      top: '5px',
                      right: '5px',
                      background: T.ink,
                      color: T.paper,
                      border: `2px solid ${T.paper}`,
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    aria-label={`Remove photo ${index + 1}`}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={T.paper} strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                </div>
              ))}
              
              {(!appState.selectedImages || appState.selectedImages.length < 4) && (
                <>
                <div onClick={() => captureListingPhotoWithCamera('add')} style={{
                  aspectRatio: '1/1',
                  border: '2px dashed #8A8A8A',
                  borderRadius: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  background: T.paper,
                  transition: 'all 0.2s ease',
                  boxSizing: 'border-box',
                  position: 'relative'
                }}>
                  <Camera size={24} style={{ color: T.ink, marginBottom: '6px' }} />
                  <span style={{ fontSize: '13px', color: T.ink, textAlign: 'center', fontWeight: 800 }}>Take photo</span>
                </div>

                <label htmlFor="library-upload" style={{
                  aspectRatio: '1/1',
                  border: '2px dashed #8A8A8A',
                  borderRadius: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  background: T.paper,
                  transition: 'all 0.2s ease',
                  boxSizing: 'border-box',
                  position: 'relative'
                }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={T.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: '6px' }}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></svg>
                  <span style={{ fontSize: '13px', color: T.ink, textAlign: 'center', fontWeight: 800 }}>Choose photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: 'none' }}
                    id="library-upload"
                    onChange={(e) => { addListingPhotos(e.target.files, 'library'); e.target.value = ''; }}
                  />
                </label>
                </>
              )}
            </div>
          </div>

          {appState.selectedImages && appState.selectedImages.length > 0 && (
            <button
              type="button"
              onClick={autoFillListingFromPhotos}
              disabled={appState.aiFilling}
              style={{
                width: '100%',
                marginBottom: '20px',
                padding: '14px',
                minHeight: '48px',
                borderRadius: '24px',
                border: `2px solid ${T.ink}`,
                background: appState.aiFilling ? T.line : T.paper,
                color: T.ink,
                fontSize: '15px',
                fontWeight: 800,
                fontFamily: T.font,
                cursor: appState.aiFilling ? 'default' : 'pointer'
              }}
            >
              {appState.aiFilling ? 'Reading your photo…' : 'Auto-fill from photo'}
            </button>
          )}

          {/* Item Details Form */}
          <div style={{ marginBottom: '20px' }}>
            <label htmlFor="sell-title" style={{ display: 'block', marginBottom: '6px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
              Title *
            </label>
            <input
              id="sell-title"
              type="text"
              placeholder="What are you selling?"
              value={appState.newItemTitle || ''}
              onChange={(e) => updateState({ newItemTitle: SecurityUtils.sanitizeInput(e.target.value) })}
              style={{
                width: '100%',
                minHeight: '48px',
                padding: '12px 14px',
                borderRadius: '12px',
                border: `2px solid ${T.ink}`,
                fontSize: '16px',
                fontWeight: 600,
                fontFamily: T.font,
                color: T.ink,
                boxSizing: 'border-box'
              }}
            />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label htmlFor="sell-price" style={{ display: 'block', marginBottom: '6px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
              Price *
            </label>
            <input
              id="sell-price"
              type="number"
              min="1"
              step="1"
              inputMode="decimal"
              placeholder="0"
              value={appState.newItemPrice || ''}
              onChange={(e) => updateState({ newItemPrice: e.target.value.replace('-', '') })}
              style={{
                width: '100%',
                minHeight: '48px',
                padding: '12px 14px',
                borderRadius: '12px',
                border: `2px solid ${T.ink}`,
                fontFamily: T.font,
                color: T.ink,
                background: T.yellow,
                fontSize: '20px',
                fontWeight: 900,
                boxSizing: 'border-box'
              }}
            />
            {appState.aiPriceHint && (
              <div style={{ marginTop: '6px', fontSize: '13px', color: T.muted }}>
                {appState.aiPriceHint}
              </div>
            )}
          </div>

          <div style={{ marginBottom: '20px' }}>
            <div id="sell-condition-label" style={{ display: 'block', marginBottom: '6px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
              Condition *
            </div>
            <div role="radiogroup" aria-labelledby="sell-condition-label" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px' }}>
              {[['new', 'New'], ['like-new', 'Like new'], ['good', 'Good'], ['fair', 'Fair']].map(([value, label]) => {
                const on = appState.newItemCondition === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => updateState({ newItemCondition: value })}
                    style={{ minHeight: '48px', borderRadius: '12px', border: `2px solid ${on ? T.ink : '#D0D0D0'}`, background: on ? T.ink : T.paper, color: on ? T.paper : T.ink, fontSize: '13px', fontWeight: 700, fontFamily: T.font, cursor: 'pointer' }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label htmlFor="sell-city" style={{ display: 'block', marginBottom: '6px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
              City *
            </label>
            <select
              id="sell-city"
              value={appState.newItemCity || ''}
              onChange={(e) => updateState({ newItemCity: e.target.value })}
              style={{
                width: '100%',
                minHeight: '48px',
                padding: '12px 14px',
                borderRadius: '12px',
                border: `2px solid ${T.ink}`,
                fontSize: '16px',
                fontWeight: 600,
                fontFamily: T.font,
                color: T.ink,
                boxSizing: 'border-box',
                background: T.paper
              }}
            >
              <option value="">Select a city…</option>
              {SUPPORTED_CITIES.map((city) => (
                <option key={city} value={city}>{city}</option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label htmlFor="sell-category" style={{ display: 'block', marginBottom: '6px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
              Category
            </label>
            <select
              id="sell-category"
              value={SELL_CATEGORIES.some(([id]) => id === appState.newItemCategory) ? appState.newItemCategory : (normalizeCategory(appState.newItemCategory) || '')}
              onChange={(e) => updateState({ newItemCategory: e.target.value })}
              style={{
                width: '100%',
                minHeight: '48px',
                padding: '12px 14px',
                borderRadius: '12px',
                border: `2px solid ${T.ink}`,
                fontSize: '16px',
                fontWeight: 600,
                fontFamily: T.font,
                color: T.ink,
                boxSizing: 'border-box',
                background: T.paper
              }}
            >
              <option value="">Pick a category (helps buyers find it)</option>
              {SELL_CATEGORIES.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: '25px' }}>
            <label htmlFor="sell-desc" style={{ display: 'block', marginBottom: '6px', color: T.ink, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '1px' }}>
              Description
            </label>
            <textarea
              id="sell-desc"
              placeholder="Describe your item..."
              value={appState.newItemDescription || ''}
              onChange={(e) => updateState({ newItemDescription: SecurityUtils.sanitizeInput(e.target.value) })}
              rows={4}
              style={{
                width: '100%',
                minHeight: '48px',
                padding: '12px 14px',
                borderRadius: '12px',
                border: `2px solid ${T.ink}`,
                fontSize: '16px',
                fontWeight: 600,
                fontFamily: T.font,
                color: T.ink,
                boxSizing: 'border-box',
                resize: 'vertical'
              }}
            />
          </div>

          {/* Submit Button */}
          <button
            onClick={async () => {
              if (!appState.newItemTitle || !appState.newItemPrice || !appState.newItemCondition || !appState.newItemCity) {
                alert('Please fill in all required fields');
                return;
              }

              if (!(parseFloat(appState.newItemPrice) > 0)) {
                alert('Please enter a price above $0');
                return;
              }

              if (!user?.uid) {
                updateState({ showAuthModal: true });
                return;
              }

              if (!appState.selectedImages || appState.selectedImages.length === 0) {
                alert('Please add at least one photo');
                return;
              }

              const listingId = 'listing_' + Date.now();
              const sellerId = user?.uid || user?.id || 'user123';

              // Publish only when every photo uploads AND the shared Firestore
              // record is written. Previously failures fell back to device-only
              // copies while still telling the seller it was listed, so buyers
              // never saw it. On failure, keep the form so the seller can retry.
              if (appState.loading) return;
              const draftListing = {
                id: listingId,
                title: SecurityUtils.sanitizeInputFinal(appState.newItemTitle),
                price: appState.newItemPrice,
                condition: appState.newItemCondition,
                category: appState.newItemCategory || undefined,
                city: SecurityUtils.sanitizeInputFinal(appState.newItemCity),
                // also set `location` since the feed filter checks city||location
                location: SecurityUtils.sanitizeInputFinal(appState.newItemCity),
                description: SecurityUtils.sanitizeInputFinal(appState.newItemDescription),
                seller_id: sellerId,
                seller_name: myDisplayName,
                created_at: Date.now(),
                status: 'active'
              };
              updateState({ loading: true });
              let published;
              try {
                published = await publishListing(firebaseNative, draftListing, appState.selectedImages);
              } finally {
                updateState({ loading: false });
              }
              if (!published.success) {
                alert(published.stage === 'upload'
                  ? "Your photos didn't upload, so the item isn't listed yet. Check your connection and tap List Item again."
                  : "We couldn't save your listing, so it isn't live yet. Check your connection and tap List Item again.");
                return;
              }
              const savedListing = published.item;

              // Surface it in the buyer feed immediately. Merge onto the CURRENT
              // feed so
              // the feed never collapses to just this one item.
              setSeededItems(prev => {
                return [savedListing, ...(prev || [])];
              });

              // Add to user listings
              const newUserListings = [...(appState.userListings || []), savedListing];
              updateState({
                userListings: newUserListings,
                showAddItem: false,
                selectedImages: [],
                newItemTitle: '',
                newItemPrice: '',
                newItemDescription: '',
                newItemCondition: '', newItemCategory: '', aiPriceHint: '',
                newItemCity: ''
              });

              // Persist the seller's own listings locally (keyed by uid) so they
              // survive relaunch independent of the unreliable web SDK. Guarded:
              // listing photos are data URLs, so a write can hit the storage
              // quota — best-effort, never crash.
              if (user?.uid) {
                try {
                  localStorage.setItem('swipecity_my_listings_' + user.uid, JSON.stringify(newUserListings));
                } catch (e) {
                  console.warn('[storage] could not persist my listings:', e?.message);
                }
              }

              alert('Item listed successfully!');
            }}
            disabled={appState.loading || !appState.newItemTitle || !(parseFloat(appState.newItemPrice) > 0) || !appState.newItemCondition || !appState.newItemCity || !appState.selectedImages || appState.selectedImages.length === 0}
            style={{
              width: '100%',
              background: (appState.loading || !appState.newItemTitle || !(parseFloat(appState.newItemPrice) > 0) || !appState.newItemCondition || !appState.newItemCity || !appState.selectedImages || appState.selectedImages.length === 0) ? T.line : T.yellow,
              color: (appState.loading || !appState.newItemTitle || !(parseFloat(appState.newItemPrice) > 0) || !appState.newItemCondition || !appState.newItemCity || !appState.selectedImages || appState.selectedImages.length === 0) ? '#6B6B6B' : T.ink,
              border: `2px solid ${(appState.loading || !appState.newItemTitle || !(parseFloat(appState.newItemPrice) > 0) || !appState.newItemCondition || !appState.newItemCity || !appState.selectedImages || appState.selectedImages.length === 0) ? T.line : T.ink}`,
              borderRadius: '28px',
              minHeight: '56px',
              padding: '0 16px',
              fontSize: '17px',
              fontWeight: 900,
              fontFamily: T.font,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
              cursor: (appState.loading || !appState.newItemTitle || !(parseFloat(appState.newItemPrice) > 0) || !appState.newItemCondition || !appState.newItemCity || !appState.selectedImages || appState.selectedImages.length === 0) ? 'not-allowed' : 'pointer'
            }}
          >
            {appState.loading ? 'Listing…' : 'List Item'}
          </button>
          <div style={{ marginTop: '8px', textAlign: 'center', fontSize: '12px', color: T.muted }}>Goes live once every photo is uploaded</div>
        </div>
      )}
      {/* Edit Listing Modal */}
        {appState.showEditModal && appState.editingListing && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 2000,
            padding: '20px'
          }}>
            <div style={{
              background: 'white',
              borderRadius: '20px',
              padding: '30px',
              maxWidth: '500px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              position: 'relative'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px' }}>
                <h2 style={{ margin: 0, color: '#111111', fontSize: '24px', fontWeight: 900, letterSpacing: '-0.5px' }}>Edit listing</h2>
                <button
                  onClick={() => updateState({ 
                    showEditModal: false, 
                    editingListing: null,
                    editTitle: '',
                    editPrice: '',
                    editDescription: '',
                    editCondition: '',
                    editImages: []
                  })}
                  style={{
                    background: '#F4F4F2',
                    border: 'none',
                    borderRadius: '50%',
                    width: '40px',
                    height: '40px',
                    fontSize: '24px',
                    cursor: 'pointer',
                    color: '#111111'
                  }}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '6px', color: '#111111', fontWeight: 800, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  Title *
                </label>
                <input
                  type="text"
                  value={appState.editTitle || ''}
                  onChange={(e) => updateState({ editTitle: SecurityUtils.sanitizeInput(e.target.value) })}
                  style={{
                    width: '100%',
                    minHeight: '48px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: '2px solid #111111',
                    fontSize: '16px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '6px', color: '#111111', fontWeight: 800, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  Price *
                </label>
                <input
                  type="number"
                  min="1"
                  inputMode="decimal"
                  value={appState.editPrice || ''}
                  onChange={(e) => updateState({ editPrice: e.target.value })}
                  style={{
                    width: '100%',
                    minHeight: '48px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: '2px solid #111111',
                    fontSize: '16px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '6px', color: '#111111', fontWeight: 800, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  Condition *
                </label>
                <select
                  value={appState.editCondition || ''}
                  onChange={(e) => updateState({ editCondition: e.target.value })}
                  style={{
                    width: '100%',
                    minHeight: '48px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: '2px solid #111111',
                    fontSize: '16px',
                    boxSizing: 'border-box'
                  }}
                >
                  <option value="">Select condition</option>
                  <option value="new">New</option>
                  <option value="like-new">Like New</option>
                  <option value="good">Good</option>
                  <option value="fair">Fair</option>
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '6px', color: '#111111', fontWeight: 800, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
                  Description
                </label>
                <textarea
                  value={appState.editDescription || ''}
                  onChange={(e) => updateState({ editDescription: SecurityUtils.sanitizeInput(e.target.value) })}
                  rows={3}
                  style={{
                    width: '100%',
                    minHeight: '48px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: '2px solid #111111',
                    fontSize: '16px',
                    boxSizing: 'border-box',
                    resize: 'vertical'
                  }}
                />
              </div>

              {/* Photo Editing Section */}
              <div style={{ marginBottom: '20px' }}>
                <h3 style={{ color: '#111111', marginBottom: '8px', fontSize: '16px' }}>Photos (up to 4)</h3>
                <p style={{ color: '#4A4A4A', fontSize: '12px', marginBottom: '15px' }}>
                  The first photo is the cover. Tap \"Make cover\" to change it.
                </p>
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: '10px',
                  marginBottom: '15px'
                }}>
                  {appState.editImages && appState.editImages.map((image, index) => (
                    <div key={index} style={{
                      position: 'relative',
                      aspectRatio: '1/1',
                      borderRadius: '10px',
                      overflow: 'hidden',
                      background: '#f5f5f5'
                    }}>
                      <img
                        src={image.url || image}
                        alt={`Edit ${index + 1}`}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover'
                        }}
                      />
                      {/* Set as Primary button for all photos */}
                      <button
                        onClick={() => {
                          // Move this photo to the front
                          const newImages = [...appState.editImages];
                          const [movedImage] = newImages.splice(index, 1);
                          newImages.unshift(movedImage);
                          updateState({ editImages: newImages });
                        }}
                        style={{
                          position: 'absolute',
                          bottom: '5px',
                          left: '5px',
                          background: index === 0 ? '#FFC20E' : '#111111',
                          color: index === 0 ? '#111111' : 'white',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '4px 8px',
                          cursor: 'pointer',
                          fontSize: '10px',
                          fontWeight: 'bold',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        {index === 0 ? 'COVER' : 'Make cover'}
                      </button>
                      
                      <button
                        onClick={() => {
                          if (window.confirm('Remove this photo?')) {
                            const newImages = appState.editImages.filter((_, i) => i !== index);
                            updateState({ editImages: newImages });
                          }
                        }}
                        style={{
                          position: 'absolute',
                          top: '5px',
                          right: '5px',
                          background: '#111111',
                          color: 'white',
                          border: '2px solid white',
                          borderRadius: '50%',
                          width: '28px',
                          height: '28px',
                          cursor: 'pointer',
                          fontSize: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  
                  {(!appState.editImages || appState.editImages.length < 4) && (
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <label htmlFor="edit-photo-upload" style={{
                        aspectRatio: '1/1',
                        border: '2px dashed #111111',
                        borderRadius: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        background: '#FFFFFF',
                        transition: 'all 0.2s ease',
                        minWidth: '80px',
                        height: '80px'
                      }}>
                        <Camera size={20} style={{ color: '#4A4A4A', marginBottom: '3px' }} />
                        <span style={{ fontSize: '10px', color: '#4A4A4A', textAlign: 'center' }}>Gallery</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          style={{ display: 'none' }}
                          id="edit-photo-upload"
                          onChange={(e) => {
                            const files = Array.from(e.target.files);
                            const currentImages = appState.editImages || [];
                            
                            if (currentImages.length + files.length > 4) {
                              alert('Maximum 4 photos allowed');
                              return;
                            }
                            
                            files.forEach(file => {
                              const reader = new FileReader();
                              reader.onload = async (event) => {
                                if (!(await isPhotoAllowed(event.target.result))) { alert(BLOCKED_PHOTO_MESSAGE); return; }
                                const newImage = {
                                  file: file,
                                  url: event.target.result,
                                  name: file.name
                                };
                                updateState({ 
                                  editImages: [...(appState.editImages || []), newImage] 
                                });
                              };
                              reader.readAsDataURL(file);
                            });
                          }}
                        />
                      </label>
                      
                      <div onClick={() => captureListingPhotoWithCamera('edit')} style={{
                        aspectRatio: '1/1',
                        border: '2px dashed #111111',
                        borderRadius: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        background: '#FFFFFF',
                        transition: 'all 0.2s ease',
                        minWidth: '80px',
                        height: '80px'
                      }}>
                        <Camera size={20} style={{ color: '#111111', marginBottom: '3px' }} />
                        <span style={{ fontSize: '10px', color: '#111111', textAlign: 'center' }}>Camera</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gap: '10px' }}>
                <button
                  onClick={handleUpdateListing}
                  disabled={!appState.editTitle || !appState.editPrice || !appState.editCondition || appState.editSaving}
                  style={{ minHeight: '48px', borderRadius: '24px', fontWeight: 800, fontSize: '15px', cursor: 'pointer', padding: '0 18px', background: (!appState.editTitle || !appState.editPrice || !appState.editCondition) ? '#E2E2E2' : '#FFC20E', color: '#111111', border: '2px solid #111111', opacity: appState.editSaving ? 0.6 : 1 }}
                >
                  {appState.editSaving ? 'Saving…' : 'Save changes'}
                </button>
                {appState.editingListing.status !== 'sold' && (
                  <button
                    onClick={handleMarkSold}
                    disabled={appState.editSaving}
                    style={{ minHeight: '48px', borderRadius: '24px', fontWeight: 800, fontSize: '15px', cursor: 'pointer', padding: '0 18px', background: '#111111', color: 'white', border: '2px solid #111111' }}
                  >
                    Mark as sold
                  </button>
                )}
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    onClick={() => updateState({ 
                      showEditModal: false, 
                      editingListing: null,
                      editTitle: '',
                      editPrice: '',
                      editDescription: '',
                      editCondition: '',
                      editImages: []
                    })}
                    style={{ minHeight: '48px', borderRadius: '24px', fontWeight: 800, fontSize: '15px', cursor: 'pointer', padding: '0 18px', flex: 1, background: 'white', color: '#111111', border: '2px solid #111111' }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDeleteListing}
                    style={{ minHeight: '48px', borderRadius: '24px', fontWeight: 800, fontSize: '15px', cursor: 'pointer', padding: '0 18px', flex: 1, background: 'white', color: '#D92D20', border: '2px solid #D92D20' }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Chat List Modal */}
        {appState.showChats && !appState.activeChat && (
            <div style={{
              position: 'fixed',
              top: 'max(0px, env(safe-area-inset-top))',
              left: 0,
              right: 0,
              bottom: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android' 
                ? '75px' // Leave room for bottom nav on Android
                : '60px', // Leave room for bottom nav on iOS
              background: 'white',
              zIndex: 999,
              display: 'flex',
              flexDirection: 'column'
            }}>
            <div style={{
              padding: '15px 20px',
              paddingTop: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
                ? (isDevelopment ? 'max(60px, env(safe-area-inset-top) + 45px)' : 'max(30px, env(safe-area-inset-top) + 15px)') // Extra padding only in development
                : 'max(15px, env(safe-area-inset-top))', // Original iOS padding
              background: '#111111',
              color: 'white',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <h2 style={{ margin: 0, fontSize: '20px' }}>Messages</h2>
              <CloseButton 
                onClick={() => {
                  console.log('Chat list close button clicked');
                  updateState({ showChats: false });
                }}
              />
            </div>

            <div style={{ flex: 1, overflow: 'auto' }}>
              {renderMyInterests()}
              {appState.chats && appState.chats.length > 0 ? (
                appState.chats.map(chat => (
                  <div
                    key={chat.id}
                    onClick={() => openChat(chat)}
                    style={{
                      padding: '15px 20px',
                      borderBottom: '1px solid #f0f0f0',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '15px',
                      background: 'white'
                    }}
                  >
                    <img
                      src={chat.item_image}
                      alt={chat.item_title}
                      style={{
                        width: '60px',
                        height: '60px',
                        borderRadius: '10px',
                        objectFit: 'cover'
                      }}
                    />
                    <div style={{ flex: 1 }}>
                      <h4 style={{ margin: 0, fontSize: '16px', color: '#111111' }}>
                        {isChatUnread(chat) && <span style={{ color: '#D92D20', marginRight: '6px' }}>●</span>}
                        {appState.currentMode === 'seller' 
                          ? chat.buyer_name 
                          : chat.seller_name}
                      </h4>
                      <p style={{ margin: '0 0 5px 0', fontSize: '14px', color: '#4A4A4A' }}>{chat.item_title}</p>
                      <p style={{ margin: 0, fontSize: '14px', color: '#6B6B6B' }}>{chat.last_message}</p>
                    </div>
                  </div>
                ))
              ) : (
                <div style={{
                  padding: '60px 20px',
                  textAlign: 'center',
                  color: '#4A4A4A'
                }}>
                  <MessageCircle size={48} style={{ marginBottom: '20px', opacity: 0.5 }} />
                  <h3 style={{ marginBottom: '10px' }}>No messages yet</h3>
                  <p>Start swiping to connect with sellers!</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Profile Panel — DISABLED: this seller-branch panel duplicated the
            shared profile panel below (which renders in both modes), causing two
            overlapping panels in seller mode. The shared panel is the full-featured
            one (real dashboard + Delete Account). This block also held a dead
            "View Analytics" button. Kept disabled rather than deleted to avoid a
            risky ~800-line removal in this render tree. */}
        {false && appState.showProfile && (
          <div style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            right: 0,
            bottom: 0,
            width: '300px',
            background: 'white',
            boxShadow: '-5px 0 15px rgba(0,0,0,0.1)',
            zIndex: 1000,
            transform: 'translateX(0)',
            transition: 'transform 0.3s ease'
          }}>
            <div style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h3 style={{ margin: 0 }}>Profile</h3>
                <CloseButton 
                  onClick={() => {
                    console.log('Profile close button clicked');
                    updateState({ showProfile: false });
                  }}
                  color="#111111"
                  backgroundColor="rgba(0,0,0,0.1)"
                />
              </div>
              
              <div style={{ textAlign: 'center', marginBottom: '30px' }}>
                <div style={{
                  position: 'relative',
                  display: 'inline-block',
                  cursor: 'pointer'
                }}
                onClick={chooseProfilePhoto}
                >
                  <img
                    key={`profile-photo-${userProfile?.photoUpdatedAt || user?.photoUpdatedAt || appState.lastPhotoUpdate || appState.forcePhotoRefresh || 'default'}`}
                    src={userProfile?.photoURL || userProfile?.avatar_url || user?.photoURL || user?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(userProfile?.displayName || user?.name || user?.displayName || user?.email || 'User')}&background=FFC20E&color=111111&size=120`}
                    alt="Profile"
                    style={{
                      width: '120px',
                      height: '120px',
                      borderRadius: '50%',
                      objectFit: 'cover',
                      border: '2px solid #111111',
                      opacity: appState.uploadingPhoto ? 0.7 : 1,
                      display: 'block'
                    }}
                    onLoad={() => console.log('📷 [ANDROID] Image loaded successfully')}
                    onError={(e) => console.log('📷 [ANDROID] Image failed to load:', e)}
                  />
                  <div style={{
                    position: 'absolute',
                    bottom: '-2px',
                    right: '-2px',
                    width: '24px',
                    height: '24px',
                    background: '#FFC20E',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '2px solid white',
                    fontSize: '12px'
                  }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                  </div>
                </div>
                <input
                  id="buyer-profile-photo-input"
                  type="file"
                  accept="image/*"
                  capture="user"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const file = e.target.files[0];
                    if (file && user) {
                      console.log('📷 Starting photo upload process...');
                      console.log('File:', file.name, file.size, 'bytes');
                      
                      // IMMEDIATE: Force refresh key FIRST to prepare for photo display
                      const refreshKey = Math.random();
                      updateState(prevState => ({ 
                        ...prevState,
                        forcePhotoRefresh: refreshKey,
                        uploadingPhoto: true
                      }));
                      
                      const reader = new FileReader();
                      reader.onload = async (event) => {
                        const imageUrl = event.target.result;
                        console.log('📷 [ANDROID] Photo loaded, size:', imageUrl.length, 'bytes');
                        if (!(await isPhotoAllowed(imageUrl))) { alert(BLOCKED_PHOTO_MESSAGE); return; }
                        
                        // Get fresh user data from localStorage
                        const currentUser = safeParseLocal('swipecity_demo_user');
                        console.log('📷 [ANDROID] Current user:', currentUser.email);
                        
                        // Create updated user with photo
                        const updatedUser = { 
                          ...currentUser,
                          ...user, // Merge with current user from context
                          photoURL: imageUrl,
                          avatar_url: imageUrl, // Store in both fields for compatibility
                          onboardingComplete: true,
                          photoUpdatedAt: Date.now()
                        };
                        
                        // Save to ALL localStorage keys to ensure persistence
                        localStorage.setItem('swipecity_demo_user', JSON.stringify(updatedUser));
                        localStorage.setItem('swipecity_mock_user', JSON.stringify(updatedUser));
                        localStorage.setItem('swipecity_user', JSON.stringify(updatedUser));
                        
                        // Also save to user-specific key
                        if (updatedUser.email) {
                          const userKey = `swipecity_user_${updatedUser.email.replace(/[@+.]/g, '_')}`;
                          localStorage.setItem(userKey, JSON.stringify(updatedUser));
                        }
                        
                        console.log('📷 [ANDROID] Photo saved to localStorage');
                        
                        // Update app state FIRST with photo refresh
                        updateState(prevState => ({ 
                          ...prevState,
                          uploadingPhoto: false,
                          photoUploadMessage: 'Photo saved!',
                          lastPhotoUpdate: Date.now(),
                          forcePhotoRefresh: refreshKey // Same key to trigger re-render
                        }));
                        
                        // THEN update user contexts in next tick to ensure state is ready
                        setTimeout(() => {
                          console.log('📷 [ANDROID] Updating user contexts...');
                          setUser(() => ({ ...updatedUser }));
                          setUserProfile(() => ({ ...updatedUser }));
                          setGlobalUser(() => ({ ...updatedUser }));
                          
                          console.log('📷 [ANDROID] Photo display should update now');
                        }, 50);
                        
                        setTimeout(() => updateState({ photoUploadMessage: null }), 2000);
                        
                        // Try Firebase sync in background (don't wait for it)
                        if (window.firebaseServices?.firestore && user.uid) {
                          window.firebaseServices.firestore.updateUserProfile(user.uid, { 
                            photoURL: imageUrl,
                            avatar_url: imageUrl 
                          }).catch(err => console.log('Firebase sync failed:', err));
                        }
                      };
                      reader.readAsDataURL(file);
                      
                      // BACKGROUND: Upload to Firebase Storage for persistence
                      updateState({ uploadingPhoto: true });
                      
                      setTimeout(async () => {
                        try {
                          const platform = window.Capacitor?.getPlatform?.() || 'web';
                          
                          // Skip Firebase upload on iOS
                          if (platform === 'ios') {
                            console.log('📷 [IOS] Skipping Firebase Storage upload - iOS offline mode');
                            return;
                          }
                          
                          console.log(`📷 [${platform.toUpperCase()}] Starting Firebase Storage upload...`);
                          const { initializeFirebaseServices, getStorageService } = await import('./services/firebase');
                          await initializeFirebaseServices();
                          const storageService = getStorageService();
                          
                          const userId = user.uid || user.id || `user_${Date.now()}`;
                          const uploadPath = `profile-photos/${userId}/${Date.now()}_${file.name}`;
                          
                          const result = await storageService.uploadImage(file, uploadPath);
                          
                          if (result.success && result.url) {
                            console.log('✅ [ANDROID] Firebase Storage upload successful:', result.url);
                            
                            // Get current user data
                            const currentUser = safeParseLocal('swipecity_demo_user');
                            const updatedUserWithFirebaseURL = { 
                              ...currentUser,
                              photoURL: result.url, // Update to Firebase URL
                              avatar_url: result.url,
                              photoUpdatedAt: Date.now()
                            };
                            
                            // Save Firebase URL to ALL localStorage keys
                            localStorage.setItem('swipecity_demo_user', JSON.stringify(updatedUserWithFirebaseURL));
                            localStorage.setItem('swipecity_mock_user', JSON.stringify(updatedUserWithFirebaseURL));
                            localStorage.setItem('swipecity_user', JSON.stringify(updatedUserWithFirebaseURL));
                            
                            if (updatedUserWithFirebaseURL.email) {
                              const userKey = `swipecity_user_${updatedUserWithFirebaseURL.email.replace(/[@+.]/g, '_')}`;
                              localStorage.setItem(userKey, JSON.stringify(updatedUserWithFirebaseURL));
                            }
                            
                            // Update ALL state contexts with Firebase URL
                            setUser(() => updatedUserWithFirebaseURL);
                            setUserProfile(() => updatedUserWithFirebaseURL);
                            setGlobalUser(() => updatedUserWithFirebaseURL);
                            
                            // Also save Firebase URL to Firestore for cross-device sync
                            if (window.firebaseServices?.firestore && user.uid) {
                              try {
                                await window.firebaseServices.firestore.updateUserProfile(user.uid, { 
                                  photoURL: result.url,
                                  avatar_url: result.url 
                                });
                                console.log('✅ [ANDROID] Photo URL saved to Firestore for cross-device sync');
                              } catch (error) {
                                console.log('⚠️ [ANDROID] Firestore save failed:', error.message);
                              }
                            }
                            
                            updateState({ photoUploadMessage: 'Photo synced to cloud!' });
                            setTimeout(() => updateState({ photoUploadMessage: null }), 2000);
                          }
                        } catch (error) {
                          console.log('📱 [ANDROID] Firebase upload failed, using local photo:', error.message);
                        } finally {
                          updateState({ uploadingPhoto: false });
                        }
                      }, 500); // Small delay to ensure local display happens first
                    }
                    // Reset input
                    e.target.value = '';
                  }}
                />
                <h4 style={{ margin: '0 0 5px 0' }}>{user?.username}</h4>
                <p style={{ color: '#4A4A4A', margin: '0 0 10px 0', fontSize: '14px' }}>{user?.email}</p>
                
                {/* Bio Section */}
                <div style={{ marginBottom: '15px' }}>
                  {appState.editingBio ? (
                    <div style={{ textAlign: 'center' }}>
                      <textarea
                        value={appState.tempBio}
                        onChange={(e) => updateState({ tempBio: e.target.value })}
                        placeholder="Tell others about yourself... (e.g., 'Trusted seller with quick responses' or 'Careful buyer, always pays promptly')"
                        style={{
                          width: '100%',
                          minHeight: '80px',
                          padding: '8px',
                          border: '1px solid #ddd',
                          borderRadius: '8px',
                          fontSize: '16px', // Prevent iOS zoom by using 16px or larger
                          fontFamily: 'inherit',
                          resize: 'vertical',
                          boxSizing: 'border-box',
                          WebkitAppearance: 'none',
                          appearance: 'none',
                          touchAction: 'manipulation',
                          userSelect: 'text',
                          WebkitUserSelect: 'text'
                        }}
                        maxLength={200}
                      />
                      <div style={{ display: 'flex', gap: '8px', marginTop: '8px', justifyContent: 'center' }}>
                        <button
                          onClick={() => {
                            console.log('📝 [ANDROID] Cancel button clicked');
                            // Close without saving
                            updateState({ 
                              editingBio: false, 
                              tempBio: ''
                            });
                          }}
                          style={{
                            background: '#D92D20',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '8px 16px',
                            fontSize: '14px',
                            cursor: 'pointer',
                            fontWeight: 'bold',
                            minHeight: '36px',
                            minWidth: '80px',
                            touchAction: 'manipulation',
                            WebkitTapHighlightColor: 'transparent'
                          }}
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => {
                            const platform = window.Capacitor?.getPlatform?.() || 'web';
                            console.log(`📝 [${platform.toUpperCase()}] Save button clicked!`);
                            console.log(`📝 [${platform.toUpperCase()}] Current tempBio:`, appState.tempBio);
                            
                            // Get ALL user data
                            const currentUser = safeParseLocal('swipecity_demo_user');
                            console.log(`📝 [${platform.toUpperCase()}] Current user from localStorage:`, currentUser.email);
                            
                            const updatedUser = { 
                              ...currentUser,
                              ...user, // Merge with context user
                              bio: appState.tempBio,
                              onboardingComplete: true,
                              bioUpdatedAt: Date.now()
                            };
                            
                            console.log(`📝 [${platform.toUpperCase()}] Updated user bio:`, updatedUser.bio);
                            
                            // Save to ALL localStorage keys
                            localStorage.setItem('swipecity_demo_user', JSON.stringify(updatedUser));
                            localStorage.setItem('swipecity_mock_user', JSON.stringify(updatedUser));
                            localStorage.setItem('swipecity_user', JSON.stringify(updatedUser));
                            
                            if (updatedUser.email) {
                              const userKey = `swipecity_user_${updatedUser.email.replace(/[@+.]/g, '_')}`;
                              localStorage.setItem(userKey, JSON.stringify(updatedUser));
                              console.log(`📝 [${platform.toUpperCase()}] Bio saved to user-specific key:`, userKey);
                            }
                            
                            console.log(`📝 [${platform.toUpperCase()}] Bio saved to localStorage`);
                            
                            // Force update ALL state contexts with delay for iOS
                            setTimeout(() => {
                              console.log(`📝 [${platform.toUpperCase()}] Updating user contexts...`);
                              setUser(() => ({ ...updatedUser }));
                              setUserProfile(() => ({ ...updatedUser }));
                              setGlobalUser(() => ({ ...updatedUser }));
                              console.log(`📝 [${platform.toUpperCase()}] User contexts updated`);
                            }, platform === 'ios' ? 100 : 0);
                            
                            // Try Firebase sync in background (will be skipped on iOS)
                            if (window.firebaseServices?.firestore && user.uid) {
                              console.log(`📝 [${platform.toUpperCase()}] Syncing bio to Firebase...`);
                              window.firebaseServices.firestore.updateUserProfile(user.uid, { bio: appState.tempBio })
                                .then(() => console.log(`📝 [${platform.toUpperCase()}] Bio synced to Firebase`))
                                .catch(err => console.log('Firebase bio sync failed:', err));
                            } else {
                              console.log(`📝 [${platform.toUpperCase()}] Skipping Firebase sync (offline mode)`);
                            }
                            
                            // Close bio editor
                            updateState({ 
                              editingBio: false, 
                              tempBio: '', 
                              savedBio: appState.tempBio,
                              onboardingStep: 1
                            });
                            
                            console.log(`📝 [${platform.toUpperCase()}] Bio saved and modal closed`);
                          }}
                          style={{
                            background: '#111111',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '8px 16px',
                            fontSize: '14px',
                            cursor: 'pointer',
                            fontWeight: 'bold',
                            minHeight: '36px',
                            minWidth: '80px',
                            touchAction: 'manipulation',
                            WebkitTapHighlightColor: 'transparent'
                          }}
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div 
                      onClick={() => updateState({ editingBio: true, tempBio: user?.bio || '' })}
                      style={{ 
                        cursor: 'pointer',
                        background: '#F4F4F2',
                        padding: '10px',
                        borderRadius: '8px',
                        minHeight: '40px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px dashed #ddd'
                      }}
                    >
                      <p style={{ 
                        color: (user?.bio || appState.savedBio) ? '#111111' : '#6B6B6B', 
                        margin: 0, 
                        fontSize: '12px', 
                        textAlign: 'center',
                        fontStyle: (user?.bio || appState.savedBio) ? 'normal' : 'italic'
                      }}>
                        {user?.bio || appState.savedBio || 'Add a bio to build trust with buyers and sellers • Click to edit'}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {appState.currentMode === 'buyer' ? (
                <>
                  <div style={{ marginBottom: '20px' }}>
                    <button
                      onClick={openSettings}
                      style={{
                        width: '100%',
                        background: '#111111',
                        color: 'white',
                        border: 'none',
                        borderRadius: '10px',
                        padding: '12px',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px'
                      }}
                    >
                      Search Preferences
                    </button>
                  </div>

                </>
              ) : (
                <>
                  <div style={{ marginBottom: '20px' }}>
                    <h5 style={{ marginBottom: '15px' }}>Seller Dashboard</h5>
                    
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                      <div style={{
                        background: '#f5f5f5',
                        borderRadius: '10px',
                        padding: '15px',
                        textAlign: 'center'
                      }}>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#111111' }}>12</div>
                        <div style={{ fontSize: '12px', color: '#4A4A4A' }}>Active Listings</div>
                      </div>
                      
                      <div style={{
                        background: '#f5f5f5',
                        borderRadius: '10px',
                        padding: '15px',
                        textAlign: 'center'
                      }}>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#111111' }}>8</div>
                        <div style={{ fontSize: '12px', color: '#4A4A4A' }}>Sales Completed</div>
                      </div>
                      
                      <div style={{
                        background: '#f5f5f5',
                        borderRadius: '10px',
                        padding: '15px',
                        textAlign: 'center'
                      }}>
                        <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#B54708' }}>2.3h</div>
                        <div style={{ fontSize: '12px', color: '#4A4A4A' }}>Avg Response Time</div>
                      </div>
                    </div>
                  </div>

                  <div style={{ marginBottom: '20px' }}>
                    <button
                      style={{
                        width: '100%',
                        background: '#111111',
                        color: 'white',
                        border: 'none',
                        borderRadius: '10px',
                        padding: '12px',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px'
                      }}
                    >
                      📊 View Analytics
                    </button>
                  </div>
                </>
              )}

              <button
                onClick={async () => {
                  try {
                    const result = await signOut();
                    if (result.success) {
                      // Also reset global app state
                      setGlobalUser(null);
                      // Reset app state including onboarding step
                      updateState({ 
                        onboardingStep: 1,
                        editingBio: false,
                        tempBio: '',
                        savedBio: ''
                      });
                    } else {
                      console.error('❌ Sign out failed:', result.error);
                      alert('Sign out failed: ' + (result.error || 'Unknown error'));
                    }
                  } catch (error) {
                    console.error('❌ Sign out failed:', error);
                    alert('Sign out failed. Please try again.');
                  }
                }}
                style={{
                  width: '100%',
                  background: '#FFFFFF',
                  color: '#111111',
                  border: '2px solid #111111',
                  borderRadius: '10px',
                  padding: '12px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                <LogOut size={16} />
                Sign Out
              </button>
            </div>
          </div>
        )}
        
    </div>
      )}
      
      {/* Shared Modals - Available in both modes */}
      {/* Individual Chat Modal */}
      {appState.activeChat && (
        <div style={{
          position: 'fixed',
          top: 'max(0px, env(safe-area-inset-top))',
          left: 0,
          right: 0,
          bottom: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android' 
            ? '75px' // Leave room for bottom nav on Android
            : '60px', // Leave room for bottom nav on iOS
          background: 'white',
          zIndex: 999,
          display: 'flex',
          flexDirection: 'column'
        }}>
          <div style={{
            padding: '15px 20px',
            paddingTop: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
              ? (isDevelopment ? 'max(60px, env(safe-area-inset-top) + 45px)' : 'max(30px, env(safe-area-inset-top) + 15px)') // Extra padding only in development
              : 'max(15px, env(safe-area-inset-top))', // Original iOS padding
            background: '#111111',
            color: 'white',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
              <button
                onClick={() => updateState({ activeChat: null })}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '44px',
                  height: '44px',
                  color: 'white',
                  cursor: 'pointer',
                  fontSize: '20px',
                  touchAction: 'manipulation',
                  WebkitTapHighlightColor: 'rgba(255,255,255,0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ←
              </button>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px' }}>
                  {appState.currentMode === 'seller' 
                    ? appState.activeChat.buyer_name 
                    : appState.activeChat.seller_name}
                </h3>
                <p style={{ margin: 0, fontSize: '14px', opacity: 0.8 }}>{appState.activeChat.item_title}</p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Report or block"
              onClick={(e) => { e.stopPropagation(); updateState({ showSafetySheet: true }); }}
              style={{ marginLeft: 'auto', marginRight: '8px', background: 'transparent', border: '2px solid rgba(255,255,255,0.5)', borderRadius: '20px', minHeight: '40px', padding: '0 12px', color: 'white', fontSize: '13px', fontWeight: 800, cursor: 'pointer' }}
            >
              Report / Block
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                updateState({ showChats: false, activeChat: null });
              }}
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                borderRadius: '50%',
                width: '40px',
                height: '40px',
                color: 'white',
                cursor: 'pointer',
                fontSize: '18px',
                touchAction: 'manipulation',
                WebkitTapHighlightColor: 'rgba(255,255,255,0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 1002
              }}
            >
              ×
            </button>
          </div>

          <div style={{
            flex: 1,
            overflow: 'auto',
            padding: '20px',
            background: '#F4F4F2'
          }}>
            {appState.activeChat && appState.activeChat.messages && appState.activeChat.messages.map(message => (
              <div
                key={message.id}
                style={{
                  marginBottom: '15px',
                  display: 'flex',
                  justifyContent: message.sender_id === myUid ? 'flex-end' : 'flex-start'
                }}
              >
                <div style={{
                  maxWidth: '70%',
                  padding: '12px 16px',
                  borderRadius: '18px',
                  background: message.sender_id === myUid ? '#111111' : '#FFFFFF',
                  color: message.sender_id === myUid ? 'white' : '#111111',
                  border: message.sender_id === myUid ? '2px solid #111111' : '2px solid #E2E2E2',
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word',
                  whiteSpace: 'pre-wrap'
                }}>
                  <p style={{ margin: '0 0 5px 0', fontSize: '14px' }}>{message.text}</p>
                  <span style={{ 
                    fontSize: '12px', 
                    opacity: 0.7,
                    display: 'block',
                    textAlign: 'right'
                  }}>
                    {message.timestamp}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div style={{
            padding: '15px 20px',
            paddingBottom: 'max(15px, env(safe-area-inset-bottom))',
            background: 'white',
            borderTop: '1px solid #eee',
            display: 'flex',
            gap: '10px',
            alignItems: 'center'
          }}>
            <input
              type="text"
              placeholder="Type a message..."
              value={appState.newMessage}
              onChange={(e) => updateState({ newMessage: e.target.value })}
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  sendMessage(appState.newMessage);
                }
              }}
              style={{
                flex: 1,
                padding: '12px 16px',
                borderRadius: '25px',
                border: '1px solid #ddd',
                fontSize: '16px',
                outline: 'none'
              }}
            />
            <button
              onClick={() => {
                sendMessage(appState.newMessage);
              }}
              disabled={!appState.newMessage.trim()}
              style={{
                background: appState.newMessage.trim() ? '#111111' : '#ddd',
                color: 'white',
                border: 'none',
                borderRadius: '50%',
                width: '45px',
                height: '45px',
                cursor: appState.newMessage.trim() ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              ➤
            </button>
          </div>
        </div>
      )}

      {/* Chat List Modal */}
      {appState.showChats && !appState.activeChat && (
        <div style={{
          position: 'fixed',
          top: 'max(0px, env(safe-area-inset-top))',
          left: 0,
          right: 0,
          bottom: 0,
          background: 'white',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column'
        }}>
          <div style={{
            padding: '15px 20px',
            paddingTop: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
              ? (isDevelopment ? 'max(60px, env(safe-area-inset-top) + 45px)' : 'max(30px, env(safe-area-inset-top) + 15px)') // Extra padding only in development
              : 'max(15px, env(safe-area-inset-top))', // Original iOS padding
            background: '#111111',
            color: 'white',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <h2 style={{ margin: 0, fontSize: '20px' }}>Messages</h2>
            <CloseButton 
              onClick={() => {
                updateState({ showChats: false });
              }}
            />
          </div>
          
          <div style={{ flex: 1, overflow: 'auto' }}>
            {renderMyInterests()}
            {appState.chats.length === 0 ? (
              <div style={{
                padding: '60px 20px',
                textAlign: 'center',
                color: '#4A4A4A'
              }}>
                <Glyph name="chat" size={64} />
                <h3 style={{ marginBottom: '10px' }}>No messages yet</h3>
                <p>Start swiping to connect with sellers!</p>
              </div>
            ) : (
              appState.chats.map((chat, i) => (
                <div
                  key={i}
                  onClick={() => openChat(chat)}
                  style={{
                    padding: '15px 20px',
                    borderBottom: '1px solid #eee',
                    cursor: 'pointer',
                    transition: 'background 0.2s ease'
                  }}
                  onMouseOver={(e) => e.currentTarget.style.background = '#F4F4F2'}
                  onMouseOut={(e) => e.currentTarget.style.background = 'white'}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <h4 style={{ margin: '0 0 5px 0', fontSize: '16px' }}>
                        {isChatUnread(chat) && <span style={{ color: '#D92D20', marginRight: '6px' }}>●</span>}
                        {appState.currentMode === 'seller' 
                          ? chat.buyer_name 
                          : chat.seller_name}
                      </h4>
                      <p style={{ margin: '0 0 5px 0', fontSize: '14px', color: '#4A4A4A' }}>{chat.item_title}</p>
                      <p style={{ margin: 0, fontSize: '13px', color: '#6B6B6B' }}>
                        {chat.messages && chat.messages.length > 0 
                          ? chat.messages[chat.messages.length - 1].text
                          : (chat.last_message || 'Start a conversation...')}
                      </p>
                    </div>
                    <span style={{ fontSize: '12px', color: '#6B6B6B' }}>
                      {chat.messages && chat.messages.length > 0 
                        ? chat.messages[chat.messages.length - 1].timestamp
                        : (chat.timestamp || '')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Profile Panel */}
      {appState.showProfile && (
        <div style={{
          position: 'fixed',
          top: 'max(0px, env(safe-area-inset-top))',
          right: 0,
          bottom: 0,
          width: '300px',
          background: 'white',
          boxShadow: '-5px 0 15px rgba(0,0,0,0.1)',
          zIndex: 1000,
          transform: 'translateX(0)',
          transition: 'transform 0.3s ease',
          // Make the panel scrollable: in seller mode the dashboard pushed the
          // Sign Out / Delete Account buttons off the bottom with no way to reach
          // them. Account deletion must be reachable (App Store 5.1.1(v)).
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch'
        }}>
          <div style={{ padding: '20px', paddingBottom: 'max(90px, env(safe-area-inset-bottom) + 90px)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0 }}>Profile</h3>
              <CloseButton 
                onClick={() => {
                  updateState({ showProfile: false });
                }}
                color="#111111"
                backgroundColor="rgba(0,0,0,0.1)"
              />
            </div>
            
            <div style={{ textAlign: 'center', marginBottom: '30px' }}>
              <div 
                style={{ 
                  position: 'relative', 
                  display: 'inline-block',
                  marginBottom: '15px',
                  cursor: 'pointer'
                }}
                onClick={chooseProfilePhoto}
              >
                <img
                  key={`seller-profile-photo-${userProfile?.photoUpdatedAt || user?.photoUpdatedAt || appState.lastPhotoUpdate || appState.forcePhotoRefresh || 'default'}`}
                  src={userProfile?.photoURL || userProfile?.avatar_url || user?.photoURL || user?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(userProfile?.displayName || user?.name || user?.displayName || user?.email || 'User')}&background=FFC20E&color=111111&size=120`}
                  alt="Profile"
                  style={{
                    width: '120px',
                    height: '120px',
                    borderRadius: '50%',
                    objectFit: 'cover',
                    border: '2px solid #111111',
                    opacity: appState.uploadingPhoto ? 0.7 : 1,
                    display: 'block'
                  }}
                  onLoad={() => console.log('📷 [ANDROID] Seller mode image loaded successfully')}
                  onError={(e) => console.log('📷 [ANDROID] Seller mode image failed to load:', e)}
                />
                <div style={{
                  position: 'absolute',
                  bottom: '-2px',
                  right: '-2px',
                  width: '24px',
                  height: '24px',
                  background: '#FFC20E',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '2px solid white',
                  fontSize: '12px'
                }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                </div>
              </div>
              <input
                id="profile-photo-input"
                type="file"
                accept="image/*"
                capture="user"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files[0];
                  if (file && user) {
                    console.log('📷 Starting photo upload process...');
                    console.log('File:', file.name, file.size, 'bytes');
                    
                    // IMMEDIATE: Show photo right away using simple auth context
                    const reader = new FileReader();
                    reader.onload = async (event) => {
                      const imageUrl = event.target.result;
                      console.log('📷 Photo loaded, updating user profile...');
                      if (!(await isPhotoAllowed(imageUrl))) { alert(BLOCKED_PHOTO_MESSAGE); return; }
                      
                      // Update the current user profile with the new photo (preserve onboarding status)
                      const currentUser = safeParseLocal('swipecity_demo_user');
                      const updatedUser = { 
                        ...currentUser, 
                        photoURL: imageUrl,
                        // Force onboarding complete to prevent going back to onboarding
                        onboardingComplete: true
                      };
                      localStorage.setItem('swipecity_demo_user', JSON.stringify(updatedUser));
                      
                      // Also save to user-specific key for persistence across logins
                      const userKey = `swipecity_user_${updatedUser.email.replace(/[@+.]/g, '_')}`;
                      localStorage.setItem(userKey, JSON.stringify(updatedUser));
                      
                      console.log('📷 Photo update - setting user with onboardingComplete:', updatedUser.onboardingComplete);
                      
                      // Update state immediately for both auth context and global - force updates
                      setUser(() => updatedUser);
                      setUserProfile(() => updatedUser);
                      setGlobalUser(() => updatedUser);
                      
                      // Force a re-render by updating app state
                      updateState(prevState => ({ 
                        ...prevState,
                        photoUploadMessage: 'Photo saved!',
                        lastPhotoUpdate: Date.now(),
                        forcePhotoRefresh: Math.random()
                      }));
                      
                      // Double-check the image is showing
                      setTimeout(() => {
                        setUser(prev => ({ ...updatedUser }));
                        setUserProfile(prev => ({ ...updatedUser }));
                        setGlobalUser(prev => ({ ...updatedUser }));
                      }, 100);
                      
                      // Also try to save to Firebase Firestore for cross-device sync
                      if (window.firebaseServices?.firestore && user.uid) {
                        try {
                          await window.firebaseServices.firestore.updateUserProfile(user.uid, { photoURL: imageUrl });
                          console.log('📷 Photo saved to Firebase for cross-device sync');
                        } catch (error) {
                          console.log('📷 Firebase profile save failed (offline mode):', error.message);
                        }
                      }
                      
                      console.log('📷 Photo updated successfully');
                    };
                    reader.readAsDataURL(file);
                    
                    // BACKGROUND: Attempt Firebase upload (non-blocking)
                    updateState({ uploadingPhoto: true });
                    
                    try {
                      const platform = window.Capacitor?.getPlatform?.() || 'web';
                      
                      // Skip Firebase upload on iOS  
                      if (platform === 'ios') {
                        console.log('📷 [IOS] Skipping Firebase Storage upload - iOS offline mode');
                        return;
                      }
                      
                      console.log(`📷 [${platform.toUpperCase()}] Attempting background upload to Firebase...`);
                      const { initializeFirebaseServices, getStorageService } = await import('./services/firebase');
                      initializeFirebaseServices();
                      const storageService = getStorageService();
                      
                      const userId = user.id || `user_${Date.now()}`;
                      const uploadPath = `profile-photos/${userId}/${Date.now()}_${file.name}`;
                      
                      // Try upload with short timeout (don't make user wait)
                      const uploadPromise = storageService.uploadImage(file, uploadPath);
                      const timeoutPromise = new Promise((_, reject) => {
                        setTimeout(() => reject(new Error('Background upload timeout')), 8000);
                      });
                      
                      const result = await Promise.race([uploadPromise, timeoutPromise]);
                      
                      if (result.success) {
                        // SUCCESS: Update to use Firebase URL 
                        console.log('✅ [ANDROID DEBUG] Seller mode Firebase upload successful:', result.url);
                        
                        // Get current user data and update with Firebase URL
                        const currentUser = safeParseLocal('swipecity_demo_user');
                        const updatedUserWithFirebaseURL = { 
                          ...currentUser, 
                          photoURL: result.url, // Use Firebase URL instead of data URL
                          avatar_url: result.url,
                          photoUpdatedAt: Date.now()
                        };
                        
                        // Save updated user with Firebase URL
                        localStorage.setItem('swipecity_demo_user', JSON.stringify(updatedUserWithFirebaseURL));
                        const userKey = `swipecity_user_${updatedUserWithFirebaseURL.email.replace(/[@+.]/g, '_')}`;
                        localStorage.setItem(userKey, JSON.stringify(updatedUserWithFirebaseURL));
                        
                        console.log('✅ [ANDROID DEBUG] Seller mode updated user with Firebase URL saved to localStorage');
                        
                        // Update ALL state contexts with Firebase URL
                        setUser({...updatedUserWithFirebaseURL});
                        setUserProfile({...updatedUserWithFirebaseURL});
                        setGlobalUser({...updatedUserWithFirebaseURL});
                        
                        console.log('✅ [ANDROID DEBUG] Seller mode all state contexts updated with Firebase URL');
                        
                        // Also save Firebase URL to Firestore for cross-device sync
                        if (window.firebaseServices?.firestore && user.uid) {
                          try {
                            await window.firebaseServices.firestore.updateUserProfile(user.uid, { 
                              photoURL: result.url,
                              avatar_url: result.url 
                            });
                            console.log('✅ [ANDROID DEBUG] Seller mode Firebase URL also saved to Firestore');
                          } catch (error) {
                            console.log('⚠️ [ANDROID DEBUG] Seller mode failed to save Firebase URL to Firestore:', error.message);
                          }
                        }
                        
                        updateState({ photoUploadMessage: 'Photo synced to cloud!' });
                        setTimeout(() => updateState({ photoUploadMessage: null }), 2000);
                      } else {
                        throw new Error(result.error || 'Upload failed');
                      }
                    } catch (error) {
                      // GRACEFUL FAILURE: User already has their photo, just log the issue
                      console.log('📱 Using local photo (cloud sync failed):', error.message);
                      updateState({ photoUploadMessage: 'Photo saved locally' });
                      setTimeout(() => updateState({ photoUploadMessage: null }), 2000);
                    } finally {
                      updateState({ uploadingPhoto: false });
                    }
                  }
                  // Reset input
                  e.target.value = '';
                }}
              />
              <h4 style={{ margin: '0 0 5px 0' }}>{user?.username}</h4>
              <p style={{ color: '#4A4A4A', margin: '0 0 5px 0', fontSize: '14px' }}>{user?.email}</p>
              <p style={{ color: '#6B6B6B', margin: '0 0 5px 0', fontSize: '11px', fontStyle: 'italic' }}>
                {appState.uploadingPhoto ? '⏳ Uploading...' : 'Tap photo to change'}
              </p>
              
              {/* Photo Upload Status */}
              {appState.photoUploadMessage && (
                <p style={{ 
                  color: appState.photoUploadMessage.includes('failed') ? '#D92D20' : '#10b981', 
                  margin: '0 0 10px 0', 
                  fontSize: '12px', 
                  fontWeight: '500',
                  textAlign: 'center'
                }}>
                  {appState.photoUploadMessage}
                </p>
              )}
              
              {/* Bio Section */}
              <div style={{ marginBottom: '15px' }}>
                {appState.editingBio ? (
                  <div style={{ textAlign: 'center' }}>
                    <textarea
                      value={appState.tempBio}
                      onChange={(e) => updateState({ tempBio: e.target.value })}
                      placeholder="Tell others about yourself... (e.g., 'Trusted seller with quick responses' or 'Careful buyer, always pays promptly')"
                      style={{
                        width: '100%',
                        minHeight: '80px',
                        padding: '8px',
                        border: '1px solid #ddd',
                        borderRadius: '8px',
                        fontSize: '16px', // Prevent iOS zoom by using 16px or larger
                        fontFamily: 'inherit',
                        resize: 'vertical',
                        boxSizing: 'border-box',
                        WebkitAppearance: 'none',
                        appearance: 'none',
                        touchAction: 'manipulation',
                        userSelect: 'text',
                        WebkitUserSelect: 'text'
                      }}
                      maxLength={200}
                    />
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px', justifyContent: 'center' }}>
                      <button
                        onClick={() => {
                          // Close without saving
                          updateState({ 
                            editingBio: false, 
                            tempBio: ''
                          });
                        }}
                        style={{
                          background: '#D92D20',
                          color: 'white',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '8px 16px',
                          fontSize: '14px',
                          cursor: 'pointer',
                          fontWeight: 'bold',
                          minHeight: '36px',
                          minWidth: '80px',
                          touchAction: 'manipulation',
                          WebkitTapHighlightColor: 'transparent'
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => {
                          const platform = window.Capacitor?.getPlatform?.() || 'web';
                          console.log(`📝 [${platform.toUpperCase()}] Seller mode bio save clicked!`);
                          console.log(`📝 [${platform.toUpperCase()}] Current tempBio:`, appState.tempBio);
                          
                          // Get ALL user data
                          const currentUser = safeParseLocal('swipecity_demo_user');
                          console.log(`📝 [${platform.toUpperCase()}] Current user from localStorage:`, currentUser.email);
                          
                          const updatedUser = { 
                            ...currentUser,
                            ...user, // Merge with context user
                            bio: appState.tempBio,
                            onboardingComplete: true,
                            bioUpdatedAt: Date.now()
                          };
                          
                          console.log(`📝 [${platform.toUpperCase()}] Updated user bio:`, updatedUser.bio);
                          
                          // Update the displayed bio immediately (display reads
                          // user.bio). Do this FIRST so it can't be blocked by a
                          // storage write.
                          setUser(() => ({ ...updatedUser }));
                          setUserProfile(() => ({ ...updatedUser }));
                          setGlobalUser({ ...updatedUser });

                          // Persist locally, GUARDED — the old code did 4 unguarded
                          // setItem calls; if any threw (quota) the handler aborted
                          // before closing the editor, so "Save did nothing".
                          try {
                            localStorage.setItem('swipecity_native_user', JSON.stringify(updatedUser));
                            localStorage.setItem('swipecity_user', JSON.stringify(updatedUser));
                          } catch (e) { console.warn('[storage] bio save skipped:', e?.message); }

                          // Persist to the Firestore profile via the REST layer that
                          // works on iOS (window.firebaseServices is never assigned).
                          if (user?.uid) {
                            firebaseNative.updateUserProfile(user.uid, { bio: appState.tempBio })
                              .catch(err => console.log('Bio sync failed:', err?.message));
                          }

                          // Close bio editor
                          updateState({
                            editingBio: false,
                            tempBio: '',
                            savedBio: appState.tempBio
                          });
                          
                          console.log(`📝 [${platform.toUpperCase()}] Bio saved and modal closed`);
                        }}
                        style={{
                          background: '#111111',
                          color: 'white',
                          border: 'none',
                          borderRadius: '6px',
                          padding: '8px 16px',
                          fontSize: '14px',
                          cursor: 'pointer',
                          fontWeight: 'bold',
                          minHeight: '36px',
                          minWidth: '80px',
                          touchAction: 'manipulation',
                          WebkitTapHighlightColor: 'transparent'
                        }}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div 
                    onClick={() => updateState({ editingBio: true, tempBio: user?.bio || '' })}
                    style={{ 
                      cursor: 'pointer',
                      background: '#F4F4F2',
                      padding: '10px',
                      borderRadius: '8px',
                      minHeight: '40px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '1px dashed #ddd'
                    }}
                  >
                    <p style={{ 
                      color: user?.bio ? '#111111' : '#6B6B6B', 
                      margin: 0, 
                      fontSize: '12px', 
                      textAlign: 'center',
                      fontStyle: user?.bio ? 'normal' : 'italic'
                    }}>
                      {user?.bio || 'Add a bio to build trust with buyers and sellers • Click to edit'}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Seller Action Buttons - Before Dashboard */}
            {appState.currentMode === 'seller' && (
              <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
                <button
                  onClick={() => updateState({ showMyListings: true, showProfile: false })}
                  style={{
                    flex: 1,
                    background: '#111111',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '10px',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    fontSize: '12px'
                  }}
                >
                  Manage
                </button>
                
                <button
                  onClick={async () => {
                    try {
                      console.log('👋 Signing out from seller profile...');
                      const result = await signOut();
                      if (result.success) {
                        console.log('✅ Sign out successful');
                      } else {
                        console.error('❌ Sign out failed:', result.error);
                        alert('Sign out failed: ' + (result.error || 'Unknown error'));
                      }
                    } catch (error) {
                      console.error('❌ Sign out failed:', error);
                      alert('Sign out failed. Please try again.');
                    }
                  }}
                  style={{
                    flex: 1,
                    background: '#FFFFFF',
                    color: '#111111',
                    border: '2px solid #111111',
                    borderRadius: '8px',
                    padding: '10px',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                    fontSize: '12px'
                  }}
                >
                  Sign Out
                </button>
              </div>
            )}

            {appState.currentMode === 'buyer' ? (
              <>
                <div style={{ marginBottom: '20px' }}>
                  <button
                    onClick={openSettings}
                    style={{
                      width: '100%',
                      background: '#111111',
                      color: 'white',
                      border: 'none',
                      borderRadius: '10px',
                      padding: '12px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px'
                    }}
                  >
                    Search Preferences
                  </button>
                </div>


                {/* Buy Profile Sign Out and Delete Account Buttons */}
                <div style={{ marginTop: '15px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <button
                    onClick={async () => {
                      try {
                        console.log('👋 Signing out from buyer profile...');
                        const result = await signOut();
                        if (result.success) {
                          console.log('✅ Sign out successful');
                        } else {
                          console.error('❌ Sign out failed:', result.error);
                          alert('Sign out failed: ' + (result.error || 'Unknown error'));
                        }
                      } catch (error) {
                        console.error('❌ Sign out failed:', error);
                        alert('Sign out failed. Please try again.');
                      }
                    }}
                    style={{
                      width: '100%',
                      background: '#FFFFFF',
                      color: '#111111',
                      border: '2px solid #111111',
                      borderRadius: '8px',
                      padding: '10px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      fontSize: '13px'
                    }}
                  >
                    Sign Out
                  </button>
                  
                  <button
                    onClick={async () => {
                      if (!window.confirm('Are you sure you want to delete your account? This action cannot be undone and will permanently delete all your data including messages, saved items, and listings.')) {
                        return;
                      }
                      if (!deleteAccount) return;
                      try {
                        console.log('🗑️ Deleting account...');
                        let deleteResult = await deleteAccount();

                        // Firebase blocks deletion when the login is too old. Re-confirm
                        // the password to get a fresh login, then retry once.
                        const needsRecentLogin = !deleteResult.success &&
                          /CREDENTIAL_TOO_OLD|LOGIN_AGAIN|recent login/i.test(deleteResult.error || '');
                        if (needsRecentLogin && reauthenticate) {
                          const password = window.prompt('For your security, please re-enter your password to delete your account:');
                          if (!password) {
                            return; // user cancelled
                          }
                          const reauth = await reauthenticate(password);
                          if (!reauth.success) {
                            alert('Could not verify your password: ' + (reauth.error || 'please try again.'));
                            return;
                          }
                          deleteResult = await deleteAccount();
                        }

                        if (deleteResult.success) {
                          console.log('✅ Account deleted successfully');
                          alert('Your account has been deleted successfully.');
                          window.location.reload();
                        } else {
                          alert('Failed to delete account: ' + (deleteResult.error || 'Please try signing out and back in, then try again.'));
                        }
                      } catch (error) {
                        console.error('❌ Account deletion failed:', error);
                        alert('Failed to delete account. Please try again or contact support.');
                      }
                    }}
                    style={{
                      width: '100%',
                      background: 'transparent',
                      color: '#D92D20',
                      border: '1px solid #ef4444',
                      borderRadius: '8px',
                      padding: '10px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      fontSize: '13px'
                    }}
                  >
                    Delete Account
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ marginBottom: '20px' }}>
                  <h5 style={{ marginBottom: '15px' }}>Seller Dashboard</h5>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    <div style={{
                      background: '#f5f5f5',
                      borderRadius: '10px',
                      padding: '15px',
                      textAlign: 'center'
                    }}>
                      <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#111111' }}>
                        {appState.userListings?.filter(listing => listing.status === 'active').length || 0}
                      </div>
                      <div style={{ fontSize: '12px', color: '#4A4A4A' }}>Active Listings</div>
                    </div>
                    
                    <div style={{
                      background: '#f5f5f5',
                      borderRadius: '10px',
                      padding: '15px',
                      textAlign: 'center'
                    }}>
                      <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#111111' }}>
                        {appState.userListings?.filter(listing => listing.status === 'sold').length || 0}
                      </div>
                      <div style={{ fontSize: '12px', color: '#4A4A4A' }}>Sales Completed</div>
                    </div>
                    
                    <div style={{
                      background: '#f5f5f5',
                      borderRadius: '10px',
                      padding: '15px',
                      textAlign: 'center'
                    }}>
                      <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#B54708' }}>
                        {(() => {
                          // Calculate average response time from chat history
                          const chatsWithResponses = appState.chats?.filter(chat => 
                            chat.messages && chat.messages.length > 1
                          ) || [];
                          
                          if (chatsWithResponses.length === 0) return 'N/A';
                          
                          let totalResponseTime = 0;
                          let responseCount = 0;
                          
                          chatsWithResponses.forEach(chat => {
                            for (let i = 1; i < chat.messages.length; i++) {
                              const currentMsg = chat.messages[i];
                              const prevMsg = chat.messages[i-1];
                              
                              // Only count responses from the current user (seller)
                              if (currentMsg.senderId !== prevMsg.senderId && 
                                  currentMsg.senderId === user?.id) {
                                const responseTime = currentMsg.timestamp - prevMsg.timestamp;
                                totalResponseTime += responseTime;
                                responseCount++;
                              }
                            }
                          });
                          
                          if (responseCount === 0) return 'N/A';
                          
                          const avgResponseTimeMs = totalResponseTime / responseCount;
                          const avgResponseTimeHours = avgResponseTimeMs / (1000 * 60 * 60);
                          
                          if (avgResponseTimeHours < 1) {
                            const minutes = Math.round(avgResponseTimeHours * 60);
                            return `${minutes}m`;
                          } else {
                            return `${avgResponseTimeHours.toFixed(1)}h`;
                          }
                        })()}
                      </div>
                      <div style={{ fontSize: '12px', color: '#4A4A4A' }}>Avg Response Time</div>
                    </div>
                  </div>
                </div>

                {/* Seller-mode Delete Account. App Store 5.1.1(v) requires in-app
                    account deletion to be reachable; the buyer branch has its own
                    copy. Sign Out is already provided by the Seller Action Buttons
                    row above, so only Delete Account is added here. */}
                <div style={{ marginTop: '15px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <button
                    onClick={async () => {
                      if (!window.confirm('Are you sure you want to delete your account? This action cannot be undone and will permanently delete all your data including messages, saved items, and listings.')) {
                        return;
                      }
                      if (!deleteAccount) return;
                      try {
                        let deleteResult = await deleteAccount();
                        const needsRecentLogin = !deleteResult.success &&
                          /CREDENTIAL_TOO_OLD|LOGIN_AGAIN|recent login/i.test(deleteResult.error || '');
                        if (needsRecentLogin && reauthenticate) {
                          const password = window.prompt('For your security, please re-enter your password to delete your account:');
                          if (!password) return;
                          const reauth = await reauthenticate(password);
                          if (!reauth.success) {
                            alert('Could not verify your password: ' + (reauth.error || 'please try again.'));
                            return;
                          }
                          deleteResult = await deleteAccount();
                        }
                        if (deleteResult.success) {
                          alert('Your account has been deleted successfully.');
                          window.location.reload();
                        } else {
                          alert('Failed to delete account: ' + (deleteResult.error || 'Please try signing out and back in, then try again.'));
                        }
                      } catch (error) {
                        alert('Failed to delete account. Please try again or contact support.');
                      }
                    }}
                    style={{
                      width: '100%',
                      background: 'transparent',
                      color: '#D92D20',
                      border: '1px solid #ef4444',
                      borderRadius: '8px',
                      padding: '10px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      fontSize: '13px'
                    }}
                  >
                    Delete Account
                  </button>
                </div>
              </>
            )}

            {user?.uid && ((user?.blockedUsers || []).length > 0 || appState.blockedUsers.length > 0) && (
              <div style={{ marginTop: '16px', padding: '12px 14px', border: '2px solid #E2E2E2', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontSize: '14px' }}>
                <span>Blocked users: {new Set([...(user?.blockedUsers || []), ...appState.blockedUsers]).size}</span>
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm('Unblock everyone you blocked? Their listings and chats will show again.')) return;
                    const res = await firebaseNative.updateUserFields({ blockedUsers: [] });
                    if (!res.success) { alert("Couldn't unblock right now. Please try again."); return; }
                    syncProfileFields({ blockedUsers: [] });
                    updateState({ blockedUsers: [] });
                    refreshChats();
                  }}
                  style={{ background: 'white', border: '2px solid #111111', borderRadius: '20px', minHeight: '36px', padding: '0 14px', fontWeight: 800, cursor: 'pointer', fontSize: '13px' }}
                >
                  Unblock all
                </button>
              </div>
            )}

            {/* Legal Links */}
            <div style={{ 
              marginTop: '20px',
              paddingTop: '20px', 
              borderTop: '1px solid #eee',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <button
                onClick={() => updateState({ showPrivacyPolicy: true })}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#4A4A4A',
                  fontSize: '12px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  padding: '4px 0'
                }}
              >
                Privacy Policy
              </button>
              <button
                onClick={() => updateState({ showTermsOfService: true })}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#4A4A4A',
                  fontSize: '12px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  padding: '4px 0'
                }}
              >
                Terms of Service
              </button>
              <div style={{ fontSize: '10px', color: '#6B6B6B', marginTop: '8px' }}>
                SwipeCity v1.0.0
              </div>
            </div>

          </div>
        </div>
      )}
      
      {/* Overlay for profile panel */}
      {appState.showProfile && (
        <div
          style={{
            position: 'fixed',
            top: 'max(0px, env(safe-area-inset-top))',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.5)',
            zIndex: 999
          }}
          onClick={() => updateState({ showProfile: false })}
        />
      )}
      
      {/* Saved Items Modal */}
      {appState.showSavedItems && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.8)',
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: 'white',
            borderRadius: '20px',
            maxWidth: '500px',
            width: '100%',
            maxHeight: '80vh',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          }}>
            {/* Header */}
            <div style={{
              padding: '20px',
              borderBottom: '1px solid #eee',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}>
              <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 'bold' }}>
                Saved Items ({appState.savedItems.length}/{appState.maxDailySaves})
              </h2>
              <button
                onClick={() => updateState({ showSavedItems: false })}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: '24px',
                  cursor: 'pointer',
                  color: '#4A4A4A'
                }}
              >
                ×
              </button>
            </div>
            
            {/* Search Bar */}
            <div style={{ padding: '15px 20px' }}>
              <input
                type="text"
                placeholder="Search saved items..."
                value={appState.savedItemsSearchQuery}
                onChange={(e) => updateState({ savedItemsSearchQuery: e.target.value })}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  minHeight: '48px',
                  padding: '12px 15px',
                  borderRadius: '24px',
                  border: '2px solid #111111',
                  fontSize: '16px'
                }}
                aria-label="Search saved items"
              />
            </div>
            
            {/* Saved Items List */}
            <div style={{
              flex: 1,
              overflowY: 'auto',
              padding: '0 20px 20px'
            }}>
              {appState.savedItems.length === 0 ? (
                <div style={{
                  textAlign: 'center',
                  padding: '40px 20px',
                  color: '#6B6B6B'
                }}>
                  <p style={{ fontSize: '16px', marginBottom: '10px' }}>No saved items yet</p>
                  <p style={{ fontSize: '14px' }}>Items you save will appear here for easy comparison</p>
                </div>
              ) : (
                appState.savedItems
                  .filter(item => {
                    const query = (appState.savedItemsSearchQuery || '').toLowerCase();
                    if (!query) return true;
                    // Null-guard each field: a saved item from an older schema or
                    // feed data missing description/price would otherwise throw a
                    // TypeError here and crash the whole app via the ErrorBoundary.
                    const title = (item.title || '').toLowerCase();
                    const desc = (item.description || '').toLowerCase();
                    const price = (item.price ?? '').toString().toLowerCase();
                    return title.includes(query) || desc.includes(query) || price.includes(query);
                  })
                  .map((item, index) => (
                    <div key={item.id} style={{
                      display: 'flex',
                      gap: '15px',
                      padding: '15px',
                      background: '#f9f9f9',
                      borderRadius: '12px',
                      marginBottom: '10px',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}>
                      <img
                        src={item.image_url}
                        alt={item.title}
                        style={{
                          width: '80px',
                          height: '80px',
                          objectFit: 'cover',
                          borderRadius: '8px'
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <h3 style={{
                          margin: '0 0 5px 0',
                          fontSize: '16px',
                          fontWeight: '600',
                          color: '#111111'
                        }}>
                          {item.title}
                        </h3>
                        <p style={{
                          margin: '0 0 5px 0',
                          fontSize: '18px',
                          fontWeight: 'bold',
                          color: '#111111'
                        }}>
                          ${item.price}
                        </p>
                        <p style={{
                          margin: 0,
                          fontSize: '12px',
                          color: '#6B6B6B'
                        }}>
                          Saved {new Date(item.savedAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div style={{ 
                        display: 'flex', 
                        flexDirection: 'column', 
                        gap: '8px',
                        alignSelf: 'flex-start'
                      }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            // Use proper interest flow instead of bypassing seller approval
                            handleExpressInterest(item);
                            // Expressing interest moves the item out of Saved.
                            const remaining = appState.savedItems.filter(i => i.id !== item.id);
                            updateState({ savedItems: remaining, showSavedItems: false });
                            if (removeSavedItemFromProfile) removeSavedItemFromProfile(item.id);
                          }}
                          style={{
                            background: '#111111',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '6px 10px',
                            fontSize: '11px',
                            cursor: 'pointer',
                            fontWeight: 'bold'
                          }}
                        >
                          Interest
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const newSavedItems = appState.savedItems.filter(i => i.id !== item.id);
                            updateState({ savedItems: newSavedItems });
                            // Persist the removal so it doesn't reappear on relaunch.
                            if (removeSavedItemFromProfile) removeSavedItemFromProfile(item.id);
                          }}
                          style={{
                            background: '#D92D20',
                            color: 'white',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '6px 10px',
                            fontSize: '11px',
                            cursor: 'pointer',
                            fontWeight: 'bold'
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
      
      {/* Daily Limit Modal */}
      {appState.showLimitModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.8)',
          zIndex: 1001,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: 'white',
            borderRadius: '20px',
            padding: '30px',
            maxWidth: '400px',
            width: '100%',
            textAlign: 'center'
          }}>
            <h2 style={{ marginBottom: '15px', color: '#B54708' }}>
              🚫 Daily Limit Reached
            </h2>
            <p style={{ marginBottom: '20px', color: '#4A4A4A' }}>
              {appState.limitModalType === 'saves' 
                ? `You've reached your daily limit of ${appState.maxDailySaves} saves.`
                : appState.limitModalType === 'swipes'
                ? `You've reached your daily limit of ${appState.maxDailySwipes} swipes.`
                : `You've reached your daily limit of ${appState.maxDailyLikes} likes.`
              }
              <br />
              Come back tomorrow to continue!
            </p>
            <button
              onClick={() => updateState({ showLimitModal: false, limitModalType: null })}
              style={{
                background: '#111111',
                color: 'white',
                border: 'none',
                borderRadius: '25px',
                padding: '12px 30px',
                fontSize: '16px',
                fontWeight: 'bold',
                cursor: 'pointer'
              }}
            >
              Got it!
            </button>
          </div>
        </div>
      )}
      
      {/* Report Modal */}
      {appState.showReportModal && appState.reportingItem && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.8)',
          zIndex: 1001,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: 'white',
            borderRadius: '20px',
            padding: '30px',
            maxWidth: '400px',
            width: '100%',
            textAlign: 'center'
          }}>
            <Glyph name="flag" size={60} />
            <h2 style={{ color: '#111111', marginBottom: '15px', fontSize: '22px' }}>
              Report Listing
            </h2>
            <p style={{ color: '#4A4A4A', marginBottom: '25px', fontSize: '14px' }}>
              Why are you reporting "{appState.reportingItem.title}"?
            </p>
            
            <div style={{ textAlign: 'left', marginBottom: '25px' }}>
              {[
                'Fake/stolen photos',
                'Spam/duplicate listing', 
                'Inappropriate content',
                'Suspected bot/scam',
                'Wrong category/misleading',
                'Other'
              ].map((reason) => (
                <label key={reason} style={{
                  display: 'flex',
                  alignItems: 'center',
                  marginBottom: '12px',
                  cursor: 'pointer',
                  padding: '8px',
                  borderRadius: '8px',
                  background: appState.selectedReportReason === reason ? '#F4F4F2' : 'transparent'
                }}>
                  <input
                    type="radio"
                    name="reportReason"
                    value={reason}
                    checked={appState.selectedReportReason === reason}
                    onChange={(e) => updateState({ selectedReportReason: e.target.value })}
                    style={{ marginRight: '12px', transform: 'scale(1.2)' }}
                  />
                  <span style={{ fontSize: '14px' }}>{reason}</span>
                </label>
              ))}
            </div>
            {!isSampleItem(appState.reportingItem) && appState.reportingItem.seller_id && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', textAlign: 'left', margin: '-10px 0 20px', padding: '10px 8px', borderTop: '1px solid #E2E2E2', cursor: 'pointer', fontSize: '14px', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={!!appState.reportAlsoBlock}
                  onChange={(e) => updateState({ reportAlsoBlock: e.target.checked })}
                  style={{ width: '18px', height: '18px' }}
                />
                Also block {appState.reportingItem.seller_name || 'this seller'} (hide all their listings and chats)
              </label>
            )}
            
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                onClick={() => updateState({ 
                  showReportModal: false, 
                  reportingItem: null, 
                  selectedReportReason: '',
                  reportAlsoBlock: false
                })}
                style={{
                  flex: 1,
                  background: '#e0e0e0',
                  color: '#4A4A4A',
                  border: 'none',
                  borderRadius: '25px',
                  padding: '12px 20px',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!appState.selectedReportReason || appState.reportSubmitting) return;
                  const item = appState.reportingItem;
                  const reason = appState.selectedReportReason;
                  if (!item) return;
                  // Samples aren't real listings: just hide it for this person.
                  if (!isSampleItem(item)) {
                    if (!user?.uid) {
                      updateState({ showReportModal: false, reportingItem: null, selectedReportReason: '', showAuthModal: true });
                      return;
                    }
                    updateState({ reportSubmitting: true });
                    const res = await firebaseNative.createReport({
                      type: 'listing',
                      item_id: item.id,
                      item_title: item.title || '',
                      reported_user_id: item.seller_id || '',
                      reason
                    });
                    if (!res.success) {
                      updateState({ reportSubmitting: false });
                      alert("Your report didn't go through. Please try again.");
                      return;
                    }
                  }
                  const newReportedItems = new Set(appState.reportedItems);
                  newReportedItems.add(item.id);
                  const hiddenItems = [...new Set([...(user?.hiddenItems || []), ...appState.hiddenItems, item.id])];
                  updateState({
                    reportedItems: newReportedItems,
                    hiddenItems,
                    userReportCount: appState.userReportCount + 1,
                    showReportModal: false,
                    reportingItem: null,
                    selectedReportReason: '',
                    reportSubmitting: false
                  });
                  const alsoBlock = appState.reportAlsoBlock && user?.uid && item.seller_id && !isSampleItem(item);
                  const blockedUsers = alsoBlock ? [...new Set([...(user?.blockedUsers || []), ...appState.blockedUsers, item.seller_id])] : null;
                  if (blockedUsers) {
                    setAppState(prev => ({
                      ...prev,
                      blockedUsers,
                      reportAlsoBlock: false,
                      chats: (prev.chats || []).filter(c => c.buyer_id !== item.seller_id && c.seller_id !== item.seller_id)
                    }));
                  }
                  if (user?.uid) {
                    const fields = blockedUsers ? { hiddenItems, blockedUsers } : { hiddenItems };
                    firebaseNative.updateUserFields(fields).then(r => { if (r.success) syncProfileFields(fields); }).catch(() => {});
                  }
                  alert(alsoBlock
                    ? "Thanks for reporting. We'll review it within 24 hours. You won't see this seller's listings or chats again."
                    : "Thanks for reporting. We'll review it within 24 hours, and you won't see this listing again.");
                }}
                disabled={!appState.selectedReportReason || appState.reportSubmitting}
                style={{
                  flex: 1,
                  background: appState.selectedReportReason ? '#111111' : '#E2E2E2',
                  color: appState.selectedReportReason ? 'white' : '#6B6B6B',
                  border: 'none',
                  borderRadius: '25px',
                  padding: '12px 20px',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  cursor: appState.selectedReportReason ? 'pointer' : 'not-allowed'
                }}
              >
                {appState.reportSubmitting ? 'Sending…' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {appState.showSafetySheet && appState.activeChat && (
        <SafetySheet
          name={chatPartner(appState.activeChat).name}
          onReport={reportChatUser}
          onBlock={blockChatUser}
          onClose={() => updateState({ showSafetySheet: false })}
        />
      )}

      {/* Bottom Navigation - Always visible when authenticated */}
      <BottomNavigation 
        currentView={appState.currentView}
        currentMode={appState.currentMode}
        chatBadge={unreadChatCount}
        sellBadge={pendingIncomingCount}
        onViewChange={(view) => {
          console.log('Changing view to:', view);

          // Profile and Chats are account features (messaging, account mgmt) —
          // require sign-in. When signed out, send the user to the auth modal
          // instead of showing an empty profile (with a "Delete Account" button
          // and no account) or other users' chat threads.
          if ((view === 'profile' || view === 'chats') && !isAuthenticated) {
            updateState({ showAuthModal: true });
            return;
          }

          if (view === 'chats' && user?.email) {
            updateState({
              currentView: view,
              showChats: true,
              showProfile: false
            });
            refreshChats();
          } else {
            updateState({ 
              currentView: view,
              showChats: view === 'chats',
              showProfile: view === 'profile'
            });
          }
        }}
        onModeChange={(mode) => {
          console.log('Changing mode to:', mode);
          
          // Guard: don't let an unfinished listing be silently abandoned when
          // switching modes. Previously this left buyer-mode view state stuck and
          // hid the swipe "Save" button. Make the user finish or cancel first.
          if (appState.showAddItem) {
            const hasContent = !!(appState.newItemTitle || appState.newItemPrice ||
              appState.newItemDescription || appState.newItemCondition || appState.newItemCity ||
              (appState.selectedImages && appState.selectedImages.length > 0));
            if (hasContent && !window.confirm('You have an unfinished listing. Discard it and switch modes? Otherwise finish posting it, or tap Cancel on the listing.')) {
              return; // stay in seller mode so the listing can be finished or cancelled
            }
            // Discarding (or empty form): fully reset the listing AND the view so
            // the buyer swipe controls reappear.
            updateState({
              currentMode: mode,
              showAddItem: false,
              showMyListings: false,
              selectedImages: [],
              newItemTitle: '',
              newItemPrice: '',
              newItemDescription: '',
              newItemCondition: '', newItemCategory: '', aiPriceHint: '',
              newItemCity: '',
              currentView: 'swipe',
              showChats: false,
              showProfile: false,
              showSavedItems: false,
              activeChat: null,
              showSwipeTutorial: mode === 'buyer' && !appState.hasSeenBuyModeTutorial
            });
            return;
          }

          // Switching modes should always return to the main browse/feed view.
          // Clear any open overlay (profile, chats, saved items, my listings) and
          // reset the view — otherwise coming back from e.g. Profile leaves
          // showProfile=true and the buyer "Save" button stays hidden.
          updateState({
            currentMode: mode,
            currentView: 'swipe',
            showProfile: false,
            showChats: false,
            activeChat: null,
            showSavedItems: false,
            showMyListings: false,
            // Show swipe tutorial when entering buy mode for the first time
            showSwipeTutorial: mode === 'buyer' && !appState.hasSeenBuyModeTutorial
          });
        }}
        onShowTutorial={showSwipeTutorial}
      />
      
      {/* Animation Components */}
      <SwipeFeedback type={showSwipeFeedback} show={showSwipeFeedback !== null} />
      {/* No match animation - this is a marketplace, not a dating app! */}
      
      {/* Mobile Controls - Admin Access - Development only */}
      {isDevelopment && !appState.showProfile && !appState.showAddItem && (
        <div style={{
          position: 'fixed',
          top: /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android'
            ? '30px' // Lower on Android to avoid status bar overlap
            : '10px', // Original iOS position
          right: '10px',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          gap: '8px'
        }}>
          {/* Admin Dashboard Access for Mobile */}
          <div style={{
            background: '#B54708',
            color: 'white',
            padding: '8px 12px',
            borderRadius: '20px',
            fontSize: '12px',
            cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
            textAlign: 'center'
          }}
          onClick={() => updateState({ showAdminDashboard: !appState.showAdminDashboard })}>
            📊 Admin
          </div>
        </div>
      )}

      {/* Privacy Policy Modal */}
      {appState.showPrivacyPolicy && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          zIndex: 10001,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: 'white',
            borderRadius: '12px',
            maxWidth: '600px',
            width: '100%',
            maxHeight: '80vh',
            overflow: 'auto',
            padding: '20px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0, fontSize: '18px' }}>Privacy Policy</h2>
              <button
                onClick={() => updateState({ showPrivacyPolicy: false })}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: '24px',
                  cursor: 'pointer',
                  color: '#4A4A4A'
                }}
              >
                ×
              </button>
            </div>
            <div style={{ fontSize: '14px', lineHeight: '1.5', color: '#111111' }}>
              <p><strong>Last Updated:</strong> December 2026</p>
              <h3>What we collect</h3>
              <ul>
                <li><strong>Account:</strong> your email address, name and optional profile photo</li>
                <li><strong>Listings and messages:</strong> photos, details and the city you choose for listings, and your chats</li>
                <li><strong>Activity:</strong> listings you like, save or pass on, interests, and the feed preferences you pick</li>
                <li><strong>Safety:</strong> reports you make and people or listings you block</li>
              </ul>
              <p>We don't collect your location, contacts, payment details or advertising identifiers, we don't show ads, and we don't sell your data or track you across other apps.</p>
              <h3>Who it's shared with</h3>
              <p>Other users see your name, photo and listings. Google Firebase stores the app's data. When you tap AI auto-fill, the photos you chose are sent to Anthropic's Claude to suggest listing details; nothing is sent otherwise.</p>
              <h3>Deleting your data</h3>
              <p>Tap Delete Account in your Profile to permanently delete your account and data.</p>
              <h3>Contact Us</h3>
              <p>Full policy: {LEGAL_SITE.replace('https://', '')}/privacy. Questions? Email us at {SUPPORT_EMAIL}.</p>
            </div>
          </div>
        </div>
      )}

      {/* Terms of Service Modal */}
      {appState.showTermsOfService && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          zIndex: 10001,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: 'white',
            borderRadius: '12px',
            maxWidth: '600px',
            width: '100%',
            maxHeight: '80vh',
            overflow: 'auto',
            padding: '20px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0, fontSize: '18px' }}>Terms of Service</h2>
              <button
                onClick={() => updateState({ showTermsOfService: false })}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: '24px',
                  cursor: 'pointer',
                  color: '#4A4A4A'
                }}
              >
                ×
              </button>
            </div>
            <div style={{ fontSize: '14px', lineHeight: '1.5', color: '#111111' }}>
              <p><strong>Last Updated:</strong> December 2026</p>
              
              <h3>Agreement to Terms</h3>
              <p>By accessing or using the SwipeCity mobile application, you agree to be bound by these Terms of Service and our Privacy Policy.</p>
              
              <h3>User Conduct</h3>
              <p>You agree to use SwipeCity only for lawful purposes. You may not:</p>
              <ul>
                <li>Post false, misleading, or fraudulent listings</li>
                <li>Sell prohibited items (weapons, illegal drugs, counterfeit goods, etc.)</li>
                <li>Harass, abuse, or harm other users</li>
                <li>Use the platform for spam or unauthorized advertising</li>
              </ul>
              
              <h3>Zero Tolerance for Objectionable Content and Abusive Users</h3>
              <p>SwipeCity has no tolerance for objectionable content or abusive behavior. This includes harassment, threats, hate speech, sexual or violent content, scams, and illegal items. You can report any listing or user and block any user from inside the app. We review every report within 24 hours, remove content that breaks these rules, and remove the accounts of users who post it.</p>
              
              <h3>Transactions</h3>
              <p>SwipeCity facilitates connections but is not party to transactions. All sales are final between buyers and sellers. We do not handle payments or guarantee transactions.</p>
              
              <h3>Prohibited Items</h3>
              <p>The following items are prohibited: illegal items, weapons, drugs, stolen goods, adult content, live animals (with exceptions), and items that infringe intellectual property rights.</p>
              
              <h3>Contact Us</h3>
              <p>Full terms: {LEGAL_SITE.replace('https://', '')}/terms. Questions? Email us at {SUPPORT_EMAIL}.</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

// Export SwipeMarketplace directly - it's wrapped with AuthProvider in AppWrapper.js
// Error boundary to prevent white screen crashes
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('❌ React Error Boundary caught error:', error, errorInfo);
    reportError(error, { componentStack: errorInfo?.componentStack });
    console.error('❌ Error stack:', error.stack);
    console.error('❌ Component stack:', errorInfo.componentStack);
    
    // Also log to localStorage for debugging on mobile
    try {
      const errorLog = {
        error: error.toString(),
        stack: error.stack,
        componentStack: errorInfo.componentStack,
        timestamp: new Date().toISOString(),
        userAgent: navigator.userAgent
      };
      localStorage.setItem('swipecity_last_error', JSON.stringify(errorLog));
    } catch (e) {
      console.error('Failed to save error log:', e);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '20px',
          backgroundColor: '#f8fafc'
        }}>
          <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#111111', marginBottom: '10px' }}>
            SwipeCity
          </div>
          <div style={{ color: '#64748b', marginBottom: '20px', textAlign: 'center' }}>
            Something went wrong. Please restart the app.
          </div>
          <div style={{ display: 'flex', gap: '10px', flexDirection: 'column', alignItems: 'center' }}>
            <button 
              onClick={() => {
                // Clear localStorage and reload
                localStorage.clear();
                window.location.reload();
              }}
              style={{
                padding: '12px 24px',
                backgroundColor: '#111111',
                color: 'white',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '16px'
              }}
            >
              Clear Data & Restart
            </button>
            <button 
              onClick={() => {
                try {
                  const errorLog = localStorage.getItem('swipecity_last_error');
                  if (errorLog) {
                    const parsed = JSON.parse(errorLog);
                    alert(`Error Details:\n\n${parsed.error}\n\nTime: ${parsed.timestamp}\n\nStack: ${parsed.stack?.substring(0, 200) || 'N/A'}`);
                  } else {
                    alert('No error log found');
                  }
                } catch (e) {
                  alert('Failed to read error log: ' + e.message);
                }
              }}
              style={{
                padding: '8px 16px',
                backgroundColor: '#64748b',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '14px'
              }}
            >
              Show Error Details
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// Wrap the main component with error boundary
// Auto-recovery from persistent crashes
const initializeWithRecovery = () => {
  try {
    const crashCount = parseInt(localStorage.getItem('swipecity_crash_count') || '0');
    if (crashCount > 2) {
      // Clear problematic data
      const keysToCheck = ['swipecity_native_user', 'swipecity_app_state', 'swipecity_items'];
      keysToCheck.forEach(key => {
        try {
          const value = localStorage.getItem(key);
          if (value) JSON.parse(value); // Test if parseable
        } catch {
          localStorage.removeItem(key);
        }
      });
      localStorage.setItem('swipecity_crash_count', '0');
    } else {
      localStorage.setItem('swipecity_crash_count', String(crashCount + 1));
    }
  } catch (e) {
    // Silent recovery
  }
};

// Initialize recovery before app starts
if (typeof window !== 'undefined') {
  initializeWithRecovery();
  
  // Auto-create demo user for first-time users
  const initializeDemoUser = () => {
    // Wrap in try/catch: this runs at module init via setTimeout, and any
    // localStorage access can throw (private mode / quota), which would surface
    // as an unhandled error rather than being safely ignored.
    try {
      const hasUser = localStorage.getItem('swipecity_user') ||
                      localStorage.getItem('swipecity_native_user') ||
                      localStorage.getItem('swipecity_demo_user');

      if (!hasUser) {
        const demoUser = {
          uid: 'demo_user_' + Date.now(),
          email: 'demo@swipecity.app',
          displayName: 'Demo User',
          emailVerified: true,
          photoURL: null,
          onboardingComplete: true,
          bio: 'Demo user',
          created_at: Date.now(),
          verified: true
        };

        localStorage.setItem('swipecity_demo_user', JSON.stringify(demoUser));

        // Trigger auth listeners
        if (window.setGlobalUser) {
          window.setGlobalUser(demoUser);
        }
      }
    } catch (e) {
      console.warn('initializeDemoUser skipped:', e?.message);
    }
  };
  
  // Initialize demo user if needed
  setTimeout(initializeDemoUser, 100);
}

const App = () => (
  <ErrorBoundary>
    <SwipeMarketplace />
  </ErrorBoundary>
);

export default App;
