import React, { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType, isQuotaExceeded } from '../firebase';
import { collection, query, where, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { AppNotification, UserProfile } from '../types';
import { Bell } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { motion, AnimatePresence } from 'motion/react';

interface NotificationBellProps {
  userProfile: UserProfile | null;
  activeTab: string;
  onNotificationClick: (notification: any) => void;
}

export default function NotificationBell({ userProfile, activeTab, onNotificationClick }: NotificationBellProps) {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const unreadCount = notifications.filter(n => !n.isRead).length;
  const [showDropdown, setShowDropdown] = useState(false);

  useEffect(() => {
    if (!userProfile || isQuotaExceeded) return;

    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', userProfile.uid),
      orderBy('createdAt', 'desc'),
      limit(10)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AppNotification));
      setNotifications(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'notifications');
    });

    return () => unsubscribe();
  }, [userProfile]);

  if (!userProfile) return null;

  return (
    <div className="relative">
      <button
        onClick={() => setShowDropdown(!showDropdown)}
        className={`relative w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all ${
          showDropdown 
            ? 'bg-neutral-900 text-white shadow-lg' 
            : 'text-neutral-400 hover:text-neutral-900 hover:bg-neutral-50'
        }`}
      >
        <Bell className={`w-4 h-4 md:w-5 md:h-5 ${unreadCount > 0 ? 'animate-pulse text-blue-500' : ''}`} />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 md:top-2 md:right-2 w-3 h-3 md:w-4 md:h-4 bg-red-500 text-white text-[7px] md:text-[8px] font-black rounded-full flex items-center justify-center border-2 border-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Basic Dropdown */}
      <AnimatePresence>
        {showDropdown && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowDropdown(false)} />
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-2xl border border-neutral-100 z-50 overflow-hidden"
            >
              <div className="p-4 border-b border-neutral-100 bg-neutral-50/50">
                <p className="text-[10px] font-black uppercase tracking-widest text-neutral-400">Son Bildirimler</p>
              </div>
              <div className="max-h-80 overflow-y-auto no-scrollbar">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center text-neutral-400">
                    <Bell className="w-8 h-8 mx-auto mb-2 opacity-20" />
                    <p className="text-[10px] font-bold uppercase">Bildirim Bulunmuyor</p>
                  </div>
                ) : (
                  notifications.map(n => (
                    <div 
                      key={n.id}
                      onClick={() => {
                        onNotificationClick(n);
                        setShowDropdown(false);
                      }}
                      className={`p-4 border-b border-neutral-50 last:border-0 hover:bg-neutral-50 transition-colors cursor-pointer ${!n.isRead ? 'bg-blue-50/20' : ''}`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-black text-[10px] uppercase text-neutral-900">{n.senderName}</span>
                        {!n.isRead && <span className="w-1.5 h-1.5 bg-blue-500 rounded-full" />}
                      </div>
                      <p className="text-xs text-neutral-600 line-clamp-2">{n.content}</p>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
