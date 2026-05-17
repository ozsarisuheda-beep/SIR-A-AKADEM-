import React, { useState, useEffect } from 'react';
import { db, auth, isQuotaExceeded } from '../firebase';
import { 
  collection, 
  addDoc, 
  getDoc,
  getDocs,
  onSnapshot, 
  query, 
  orderBy, 
  serverTimestamp, 
  doc, 
  updateDoc, 
  deleteDoc,
  increment,
  where,
  limit
} from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Heart, 
  MessageSquare, 
  Send, 
  Trash2, 
  Share2, 
  Clock, 
  Trophy,
  Calendar,
  MessageCircle,
  MoreVertical,
  RefreshCw
} from 'lucide-react';
import { UserProfile } from '../types';

interface GraduationPost {
  id: string;
  userId: string;
  userDisplayName: string;
  content: string;
  createdAt: any;
  likeCount: number;
  likes: Record<string, boolean>;
}

interface GraduationComment {
  id: string;
  postId: string;
  parentCommentId?: string;
  userId: string;
  userDisplayName: string;
  content: string;
  createdAt: any;
  likeCount: number;
  likes: Record<string, boolean>;
}

export default function GraduationWall({ userProfile }: { userProfile: UserProfile | null }) {
  const [posts, setPosts] = useState<GraduationPost[]>([]);
  const [newPost, setNewPost] = useState('');
  const [loading, setLoading] = useState(true);
  const [targetDateLabel, setTargetDateLabel] = useState('2026-06-15T09:00:00');
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, isFinished: false });

  function calculateTimeLeft(target: number) {
    const now = new Date().getTime();
    const difference = target - now;
    
    if (difference <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0, isFinished: true };
    
    return {
      days: Math.floor(difference / (1000 * 60 * 60 * 24)),
      hours: Math.floor((difference / (1000 * 60 * 60)) % 24),
      minutes: Math.floor((difference / 1000 / 60) % 60),
      seconds: Math.floor((difference / 1000) % 60),
      isFinished: false
    };
  }

  useEffect(() => {
    if (isQuotaExceeded) return;
    
    const fetchGraduationDate = async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'graduation_date'));
        if (snap.exists()) {
          const val = snap.data().value;
          if (val) {
            setTargetDateLabel(val);
            const target = new Date(val).getTime();
            setTimeLeft(calculateTimeLeft(target) as any);
          }
        }
      } catch (error) {
        console.error("Settings fetch error:", error);
      }
    };
    
    fetchGraduationDate();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const target = new Date(targetDateLabel).getTime();
      const nextTime = calculateTimeLeft(target);
      setTimeLeft(nextTime as any);
    }, 1000);
    return () => clearInterval(timer);
  }, [targetDateLabel]);

  useEffect(() => {
    if (isQuotaExceeded) {
      setLoading(false);
      return;
    }
    
    const fetchPosts = async (force = false) => {
      // Use 10 min cache for posts to save reads
      const cacheKey = 'graduation_posts_cache';
      const cacheTimeKey = 'graduation_posts_cache_time';
      const cachedData = localStorage.getItem(cacheKey);
      const cachedTime = localStorage.getItem(cacheTimeKey);

      if (!force && cachedData && cachedTime && (Date.now() - parseInt(cachedTime) < 10 * 60 * 1000)) {
        setPosts(JSON.parse(cachedData));
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const q = query(collection(db, 'graduation_posts'), orderBy('createdAt', 'desc'), limit(50));
        const snapshot = await getDocs(q);
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GraduationPost));
        setPosts(data);
        localStorage.setItem(cacheKey, JSON.stringify(data));
        localStorage.setItem(cacheTimeKey, Date.now().toString());
      } catch (error) {
        console.error("Posts fetch error:", error);
      } finally {
        setLoading(false);
      }
    };
    
    fetchPosts();
    // Expose fetchPosts to context if needed? Or just use a handler
    (window as any).refreshGraduationPosts = () => fetchPosts(true);
  }, []);

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPost.trim() || !userProfile || isQuotaExceeded) return;

    try {
      await addDoc(collection(db, 'graduation_posts'), {
        userId: userProfile.uid,
        userDisplayName: userProfile.displayName || 'Anonim',
        content: newPost.trim(),
        createdAt: serverTimestamp(),
        likeCount: 0,
        likes: {}
      });
      setNewPost('');
    } catch (err) {
      console.error("Post creation error:", err);
    }
  };

  return (
    <div className="space-y-8 pb-20">
      {/* Countdown Card */}
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-neutral-900 text-white p-8 rounded-[2.5rem] shadow-2xl relative overflow-hidden"
      >
        <div className="absolute top-0 right-0 p-8 opacity-10 rotate-12">
          <Trophy size={160} />
        </div>
        
        <div className="relative z-10 text-center space-y-6">
          <div className="inline-flex items-center space-x-2 bg-white/10 px-4 py-2 rounded-full backdrop-blur-sm">
            <Clock size={16} className="text-blue-400" />
            <span className="text-xs font-black uppercase tracking-widest">
              {timeLeft.isFinished ? 'TÖREN BAŞLADI' : 'Geri Sayım Başladı'}
            </span>
          </div>
          
          <h2 className="text-4xl sm:text-5xl font-black tracking-tighter">
            {timeLeft.isFinished ? 'MEZUNİYET GELDİ!' : 'MEZUNİYET SAATİ'}
          </h2>
          <p className="text-neutral-400 text-sm font-medium">
            {timeLeft.isFinished ? 'Tebrikler mezun oldun! Başarıların daim olsun.' : 'Büyük gün için heyecanlı mısın? Zafer yakın!'}
          </p>

          <div className="grid grid-cols-4 gap-4 max-w-2xl mx-auto">
            <CountdownUnit value={timeLeft.days} label="GÜN" />
            <CountdownUnit value={timeLeft.hours} label="SAAT" />
            <CountdownUnit value={timeLeft.minutes} label="DAKİKA" />
            <CountdownUnit value={timeLeft.seconds} label="SANİYE" />
          </div>
          
          {userProfile?.role === 'admin' && (
            <div className="pt-4 opacity-50 text-[9px] font-bold">
              Hedef: {new Date(targetDateLabel).toLocaleString('tr-TR')}
            </div>
          )}
        </div>
      </motion.div>

      {/* Share Box */}
      <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-neutral-100">
        <form onSubmit={handleCreatePost} className="space-y-4">
          <div className="flex space-x-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-100 flex items-center justify-center text-blue-600 font-bold">
              {userProfile?.displayName?.[0] || 'S'}
            </div>
            <textarea
              value={newPost}
              onChange={(e) => setNewPost(e.target.value)}
              placeholder="Mezuniyet yolunda neler hissediyorsun? Paylaş!"
              className="flex-1 bg-neutral-50 border-none rounded-2xl p-4 text-sm focus:ring-2 focus:ring-blue-500 min-h-[100px] resize-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!newPost.trim()}
              className="bg-blue-600 text-white px-6 py-3 rounded-xl font-bold text-sm flex items-center space-x-2 transition-all hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
            >
              <Send size={16} />
              <span>Paylaş</span>
            </button>
          </div>
        </form>
      </div>

      {/* Wall Stream */}
      <div className="space-y-6">
        <div className="flex items-center justify-between px-4">
          <div className="flex items-center space-x-4">
            <h3 className="font-black text-xl tracking-tight">Mezuniyet Duvarı</h3>
            {userProfile?.role === 'admin' && (
              <button 
                onClick={() => (window as any).refreshGraduationPosts?.()}
                disabled={loading}
                className="p-2 bg-neutral-100 text-neutral-500 rounded-lg hover:bg-neutral-200 transition-all disabled:opacity-50"
                title="Yenile"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>
            )}
          </div>
          <div className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
            {posts.length} Paylaşım
          </div>
        </div>

        <AnimatePresence>
          {posts.map((post) => (
            <PostCard key={post.id} post={post} userProfile={userProfile} />
          ))}
        </AnimatePresence>
        
        {loading && (
          <div className="py-12 text-center text-neutral-400">
            <motion.div 
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
              className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full mx-auto"
            />
          </div>
        )}
      </div>
    </div>
  );
}

function CountdownUnit({ value, label }: { value: number, label: string }) {
  return (
    <div className="bg-white/5 backdrop-blur-md p-4 rounded-3xl border border-white/10">
      <div className="text-3xl sm:text-5xl font-black mb-1 tabular-nums">{value.toString().padStart(2, '0')}</div>
      <div className="text-[10px] font-bold text-white/40 tracking-widest">{label}</div>
    </div>
  );
}

function PostCard({ post, userProfile }: { post: GraduationPost, userProfile: UserProfile | null }) {
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<GraduationComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [isLiking, setIsLiking] = useState(false);

  useEffect(() => {
    if (!showComments || isQuotaExceeded) return;
    
    const fetchComments = async () => {
      const cacheKey = `comments_cache_${post.id}`;
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        setComments(JSON.parse(cached));
      }

      try {
        const q = query(
          collection(db, 'graduation_posts', post.id, 'comments'), 
          orderBy('createdAt', 'asc'),
          limit(100)
        );
        const snapshot = await getDocs(q);
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GraduationComment));
        setComments(data);
        localStorage.setItem(cacheKey, JSON.stringify(data));
      } catch (error) {
        console.error("Comments fetch error:", error);
      }
    };
    
    fetchComments();
  }, [showComments, post.id]);

  const toggleLike = async () => {
    if (!userProfile || isLiking || isQuotaExceeded) return;
    setIsLiking(true);
    const isLiked = post.likes?.[userProfile.uid];
    const postRef = doc(db, 'graduation_posts', post.id);

    try {
      await updateDoc(postRef, {
        [`likes.${userProfile.uid}`]: isLiked ? null : true,
        likeCount: increment(isLiked ? -1 : 1)
      });
    } catch (err) {
      console.error("Like error:", err);
    } finally {
      setIsLiking(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent, parentId?: string) => {
    e.preventDefault();
    if (!newComment.trim() || !userProfile || isQuotaExceeded) return;

    try {
      await addDoc(collection(db, 'graduation_posts', post.id, 'comments'), {
        postId: post.id,
        parentCommentId: parentId || null,
        userId: userProfile.uid,
        userDisplayName: userProfile.displayName || 'Anonim',
        content: newComment.trim(),
        createdAt: serverTimestamp(),
        likeCount: 0,
        likes: {}
      });
      setNewComment('');
    } catch (err) {
      console.error("Comment creation error:", err);
    }
  };

  const handleDeletePost = async () => {
    if (!window.confirm("Bu paylaşımı silmek istediğinize emin misiniz?")) return;
    try {
      await deleteDoc(doc(db, 'graduation_posts', post.id));
    } catch (err) {
      console.error("Delete error:", err);
    }
  };

  const isLiked = userProfile ? !!post.likes?.[userProfile.uid] : false;

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white rounded-[2rem] border border-neutral-100 shadow-sm overflow-hidden"
    >
      <div className="p-6 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center text-orange-600 font-bold uppercase">
              {post.userDisplayName[0]}
            </div>
            <div>
              <div className="font-bold text-sm text-neutral-900">{post.userDisplayName}</div>
              <div className="text-[10px] text-neutral-400 font-medium">
                {post.createdAt ? new Date(post.createdAt.seconds * 1000).toLocaleString('tr-TR') : '...'}
              </div>
            </div>
          </div>
          {(userProfile?.uid === post.userId || userProfile?.role === 'admin') && (
            <button onClick={handleDeletePost} className="p-2 text-neutral-300 hover:text-red-500 transition-colors">
              <Trash2 size={16} />
            </button>
          )}
        </div>

        {/* Content */}
        <div className="text-neutral-700 text-sm leading-relaxed whitespace-pre-wrap">
          {post.content}
        </div>

        {/* Actions */}
        <div className="flex items-center space-x-6 pt-2">
          <button 
            onClick={toggleLike}
            className={`flex items-center space-x-2 text-xs font-bold transition-all duration-75 active:scale-90 ${isLiked ? 'text-red-500 scale-110' : 'text-neutral-400 hover:text-red-500'}`}
          >
            <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
            <span>{post.likeCount || 0}</span>
          </button>
          <button 
            onClick={() => setShowComments(!showComments)}
            className={`flex items-center space-x-2 text-xs font-bold transition-all duration-75 active:scale-95 ${showComments ? 'text-blue-600' : 'text-neutral-400 hover:text-blue-600'}`}
          >
            <MessageSquare size={18} />
            <span>Yorumlar</span>
          </button>
        </div>
      </div>

      {/* Comment Section */}
      <AnimatePresence>
        {showComments && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-neutral-50 px-6 py-6 border-t border-neutral-100"
          >
            <div className="space-y-6">
              {/* Nested Comments Rendering */}
              <div className="space-y-4">
                {comments.filter(c => !c.parentCommentId).map((comment) => (
                  <CommentItem 
                    key={comment.id} 
                    comment={comment} 
                    replies={comments.filter(r => r.parentCommentId === comment.id)}
                    userProfile={userProfile}
                    onDelete={async (id) => {
                      if (!window.confirm("Silinsin mi?")) return;
                      await deleteDoc(doc(db, 'graduation_posts', post.id, 'comments', id));
                    }}
                    onLike={async (c) => {
                      if (!userProfile) return;
                      const hasL = c.likes?.[userProfile.uid];
                      await updateDoc(doc(db, 'graduation_posts', post.id, 'comments', c.id), {
                        [`likes.${userProfile.uid}`]: hasL ? null : true,
                        likeCount: increment(hasL ? -1 : 1)
                      });
                    }}
                    onReply={(content, pid) => {
                      // Small inner form handle logic
                    }}
                    postId={post.id}
                  />
                ))}
              </div>

              {/* New Comment Input */}
              <form onSubmit={handleAddComment} className="flex items-center space-x-2 mt-4">
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Yorum yap..."
                  className="flex-1 bg-white border border-neutral-200 rounded-xl px-4 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
                <button 
                  type="submit" 
                  disabled={!newComment.trim()}
                  className="p-2 bg-blue-600 text-white rounded-xl disabled:opacity-50 transition-all duration-75 active:scale-90"
                >
                  <Send size={16} />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function CommentItem({ comment, replies, userProfile, onDelete, onLike, postId }: any) {
  const [isReplying, setIsReplying] = useState(false);
  const [replyText, setReplyText] = useState('');

  const submitReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !userProfile) return;

    try {
      await addDoc(collection(db, 'graduation_posts', postId, 'comments'), {
        postId,
        parentCommentId: comment.id,
        userId: userProfile.uid,
        userDisplayName: userProfile.displayName || 'Anonim',
        content: replyText.trim(),
        createdAt: serverTimestamp(),
        likeCount: 0,
        likes: {}
      });
      // Log for notification
      await addDoc(collection(db, 'graduation_activity_log'), {
        type: 'comment',
        userId: userProfile.uid,
        postId: postId,
        createdAt: serverTimestamp()
      });
      setReplyText('');
      setIsReplying(false);
    } catch (err) {
      console.error(err);
    }
  };

  const isLiked = userProfile ? !!comment.likes?.[userProfile.uid] : false;

  return (
    <div className="space-y-3">
      <div className="flex space-x-3">
        <div className="w-8 h-8 rounded-lg bg-neutral-200 flex items-center justify-center text-[10px] font-black uppercase text-neutral-500">
          {comment.userDisplayName[0]}
        </div>
        <div className="flex-1 bg-white p-3 rounded-2xl border border-neutral-100 shadow-sm">
          <div className="flex justify-between items-start">
            <span className="font-bold text-xs text-neutral-900">{comment.userDisplayName}</span>
            <div className="flex items-center space-x-2">
               <span className="text-[9px] text-neutral-400">
                {comment.createdAt ? new Date(comment.createdAt.seconds * 1000).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '...'}
               </span>
               {(userProfile?.uid === comment.userId || userProfile?.role === 'admin') && (
                 <button onClick={() => onDelete(comment.id)} className="text-neutral-300 hover:text-red-500 transition-colors">
                   <Trash2 size={12} />
                 </button>
               )}
            </div>
          </div>
          <p className="text-xs text-neutral-600 mt-1">{comment.content}</p>
          <div className="flex items-center space-x-4 mt-2">
            <button 
              onClick={() => onLike(comment)}
              className={`flex items-center space-x-1 text-[10px] font-bold transition-all duration-75 active:scale-90 ${isLiked ? 'text-red-500' : 'text-neutral-400'}`}
            >
              <Heart size={12} fill={isLiked ? 'currentColor' : 'none'} />
              <span>{comment.likeCount || 0}</span>
            </button>
            <button 
              onClick={() => setIsReplying(!isReplying)}
              className="text-[10px] font-bold text-neutral-400 hover:text-blue-600 flex items-center space-x-1 transition-all duration-75 active:scale-95"
            >
              <MessageCircle size={12} />
              <span>Yanıtla</span>
            </button>
          </div>
        </div>
      </div>

      {/* Reply Input */}
      {isReplying && (
        <form onSubmit={submitReply} className="ml-11 flex items-center space-x-2">
          <input 
            autoFocus
            type="text" 
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Yanıtını yaz..."
            className="flex-1 bg-white border border-neutral-200 rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-blue-500 outline-none"
          />
          <button type="submit" className="p-1.5 bg-blue-600 text-white rounded-lg transition-all duration-75 active:scale-90">
            <Send size={12} />
          </button>
        </form>
      )}

      {/* Render Replies */}
      {replies.length > 0 && (
        <div className="ml-11 space-y-3 border-l-2 border-neutral-100 pl-4 py-1">
          {replies.map((reply: any) => (
             <div key={reply.id} className="flex space-x-2">
                <div className="w-6 h-6 rounded-md bg-neutral-100 flex items-center justify-center text-[8px] font-black uppercase text-neutral-400">
                  {reply.userDisplayName[0]}
                </div>
                <div className="flex-1 bg-white/50 p-2 rounded-xl border border-neutral-100">
                   <div className="flex justify-between items-center">
                     <span className="font-bold text-[10px] text-neutral-700">{reply.userDisplayName}</span>
                     {(userProfile?.uid === reply.userId || userProfile?.role === 'admin') && (
                        <button onClick={() => onDelete(reply.id)} className="text-neutral-300 hover:text-red-500">
                          <Trash2 size={10} />
                        </button>
                     )}
                   </div>
                   <p className="text-xs text-neutral-600 mt-0.5">{reply.content}</p>
                   <button 
                    onClick={() => onLike(reply)}
                    className={`mt-1 flex items-center space-x-1 text-[9px] font-bold ${reply.likes?.[userProfile?.uid || ''] ? 'text-red-500' : 'text-neutral-400'}`}
                   >
                    <Heart size={10} fill={reply.likes?.[userProfile?.uid || ''] ? 'currentColor' : 'none'} />
                    <span>{reply.likeCount || 0}</span>
                  </button>
                </div>
             </div>
          ))}
        </div>
      )}
    </div>
  );
}
