import React, { useState, useEffect } from 'react';
import { CloudRain, Sun, Droplet, MessageCircle, Send, Award, ThumbsUp } from 'lucide-react';
import './Community.css';

const LOCAL_STORAGE_KEY = 'krishi_community_user_posts';

const deduplicatePosts = (list) => {
    const seenIds = new Set();
    const seenKeys = new Set();
    const result = [];
    for (const p of list) {
        if (!p) continue;
        const id = p.id || p._id;
        const sig = `${(p.user || '').trim().toLowerCase()}|${(p.content || '').trim().toLowerCase()}`;
        if ((id && seenIds.has(id)) || seenKeys.has(sig)) continue;
        if (id) seenIds.add(id);
        seenKeys.add(sig);
        result.push(p);
    }
    return result;
};

const getStoredUserPosts = () => {
    try {
        const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
        const parsed = saved ? JSON.parse(saved) : [];
        const deduped = deduplicatePosts(Array.isArray(parsed) ? parsed : []);
        if (Array.isArray(parsed) && deduped.length !== parsed.length) {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(deduped));
        }
        return deduped;
    } catch {
        return [];
    }
};

const saveUserPostPermanently = (post, replaceId = null) => {
    try {
        const existing = getStoredUserPosts();
        const newId = post.id || post._id;
        const filtered = existing.filter(p => {
            const pid = p.id || p._id;
            return pid !== newId && (!replaceId || pid !== replaceId);
        });
        const updated = deduplicatePosts([post, ...filtered]);
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
    } catch (err) {
        console.error('Failed to save post to localStorage:', err);
    }
};

const MOCK_NEWS = [
    { id: 1, title: "Monsoon Expected Early", desc: "Heavy rains predicted for next week. Prepare drainage.", type: "weather" },
    { id: 2, title: "Soil Health Alert", desc: "Nitrogen deficiency observed in local soil samples.", type: "soil" },
    { id: 3, title: "Govt. Subsidy on Solar Pumps", desc: "Apply before 30th to get 40% subsidy on new installations.", type: "policy" },
];

const INITIAL_POSTS = [
    { id: 'sample_1', user: "Dr. A. Swaminathan", role: "Expert", content: "To prevent root rot in tomatoes during monsoon, ensure raised beds are at least 15cm high. Also, apply Trichoderma viride.", likes: 142, replies: 12 },
    { id: 'sample_2', user: "Rajesh Farmer", role: "Farmer", content: "My wheat leaves are turning yellow at the tips. Is this water stress or a disease? I watered them 2 days ago.", likes: 8, replies: 5 },
    { id: 'sample_3', user: "Kissan Seva Kendra", role: "Expert", content: "⚠️ ALERT: Fall Armyworm detected in local maize crops. Check your fields early morning for larvae.", likes: 89, replies: 24 },
    { id: 'sample_4', user: "Vikram Singh", role: "Farmer", content: "Success story! I switched to organic neem spray for my Brinjal crop and the borer attack has reduced by 90%. Happy to share formula.", likes: 56, replies: 18 },
    { id: 'sample_5', user: "Amit Kumar", role: "Farmer", content: "What is the current mandi price for Onion in Nashik? Hearing rumors of a price drop.", likes: 12, replies: 7 },
    { id: 'sample_6', user: "Dr. Priya Sharma", role: "Expert", content: "For late blight in potatoes, spray Mancozeb 75% WP @ 2.5g/liter. Repeat every 7-10 days. Remove infected plants immediately.", likes: 78, replies: 15 },
    { id: 'sample_7', user: "Suresh Patel", role: "Farmer", content: "Just installed drip irrigation in my 2-acre cotton field. Water consumption reduced by 60%! Best investment ever 💧", likes: 134, replies: 32 },
    { id: 'sample_8', user: "Meena Devi", role: "Farmer", content: "Can anyone suggest good quality hybrid tomato seeds for summer planting? Looking for heat-resistant varieties.", likes: 23, replies: 11 },
    { id: 'sample_9', user: "Dr. Kumar Patel", role: "Expert", content: "Reminder: Soil testing is crucial before applying fertilizers. Over-fertilization harms both crops and soil health. Get your soil tested at nearest Krishi Vigyan Kendra.", likes: 95, replies: 8 },
    { id: 'sample_10', user: "Ramesh Yadav", role: "Farmer", content: "My chili plants have white powdery coating on leaves. Is this powdery mildew? What organic treatment works best?", likes: 19, replies: 14 },
    { id: 'sample_11', user: "Lakshmi Farms", role: "Farmer", content: "Harvested 45 quintals of rice per acre using SRI method! Traditional method gave only 32 quintals. SRI is the future 🌾", likes: 167, replies: 28 },
    { id: 'sample_12', user: "Dr. Meena Kumari", role: "Expert", content: "Vermicompost application tips: Apply 5 tons/hectare before sowing. Mix well with soil. Results visible in 2-3 weeks. Boosts soil microbes naturally.", likes: 112, replies: 19 },
    { id: 'sample_13', user: "Anil Deshmukh", role: "Farmer", content: "Government announced PM-KUSUM scheme for solar pumps. 90% subsidy available! Applied yesterday, process is simple.", likes: 201, replies: 45 },
    { id: 'sample_14', user: "Priya Agro", role: "Farmer", content: "Looking to buy second-hand tractor in good condition. Budget 3-4 lakhs. Anyone selling in Maharashtra region?", likes: 15, replies: 9 },
    { id: 'sample_15', user: "Dr. Arun Verma", role: "Expert", content: "Market analysis: Organic produce prices are 30-40% higher than conventional. Consider organic certification if you practice chemical-free farming.", likes: 88, replies: 22 },
];

export default function Community() {
    const [posts, setPosts] = useState([]);
    const [newQuery, setNewQuery] = useState("");
    const [loading, setLoading] = useState(true);

    // Fetch posts from backend + localStorage on mount
    useEffect(() => {
        const fetchPosts = async () => {
            const userSaved = getStoredUserPosts();
            try {
                const { communityAPI } = await import('../utils/api');
                const response = await communityAPI.getPosts();

                let baseList = INITIAL_POSTS;
                if (response.success && Array.isArray(response.data?.posts) && response.data.posts.length > 0) {
                    baseList = response.data.posts;
                }

                // Merge user-saved posts at top, avoiding duplicates (by id or content)
                setPosts(deduplicatePosts([...userSaved, ...baseList]));
            } catch (error) {
                console.error('Failed to fetch posts:', error);
                setPosts(deduplicatePosts([...userSaved, ...INITIAL_POSTS]));
            } finally {
                setLoading(false);
            }
        };

        fetchPosts();
    }, []);

    const handlePostSubmit = async (e) => {
        e.preventDefault();
        if (!newQuery.trim()) {
            alert("Please type a question first!");
            return;
        }

        const post = {
            id: 'post_' + Date.now(),
            user: "You (Farmer)",
            role: "Farmer",
            content: newQuery.trim(),
            likes: 0,
            replies: 0,
            createdAt: new Date().toISOString()
        };

        // 1. Permanently store in localStorage (survives refresh and app close)
        saveUserPostPermanently(post);

        // 2. Optimistically update UI
        setPosts(prev => [post, ...prev]);
        setNewQuery("");

        // 3. Sync to backend API (stored in MongoDB or server JSON file)
        try {
            const { communityAPI } = await import('../utils/api');
            const response = await communityAPI.createPost(post);

            if (response.success && response.data?.post) {
                const serverPost = response.data.post;
                saveUserPostPermanently(serverPost, post.id);
                setPosts(prev => deduplicatePosts([
                    serverPost,
                    ...prev.filter(p => (p.id || p._id) !== post.id && (p.id || p._id) !== (serverPost.id || serverPost._id))
                ]));
            }
        } catch (error) {
            console.warn('Backend sync failed, post saved locally:', error);
        }
    };

    const handleLike = async (postId) => {
        setPosts(prev => prev.map(p => {
            if ((p.id || p._id) === postId) {
                const updated = { ...p, likes: (p.likes || 0) + 1 };
                const userStored = getStoredUserPosts();
                if (userStored.some(sp => (sp.id || sp._id) === postId)) {
                    saveUserPostPermanently(updated);
                }
                return updated;
            }
            return p;
        }));

        try {
            const { communityAPI } = await import('../utils/api');
            await communityAPI.likePost(postId);
        } catch (err) {
            console.warn('Failed to sync like:', err);
        }
    };

    return (
        <div className="community-page container">
            {/* Sidebar: News & Weather */}
            <aside className="sidebar">
                <div className="widget glass weather-widget">
                    <h3><CloudRain size={20} /> Local Weather</h3>
                    <div className="weather-data">
                        <div className="temp">28°C</div>
                        <div className="condition">Cloudy</div>
                    </div>
                    <div className="details">
                        <span><Droplet size={14} /> 78% Hum</span>
                        <span><Sun size={14} /> UV Mod</span>
                    </div>
                </div>

                <div className="widget glass news-widget">
                    <h3>📢 Local Updates</h3>
                    {MOCK_NEWS.map(news => (
                        <div key={news.id} className="news-item">
                            <h4>{news.title}</h4>
                            <p>{news.desc}</p>
                        </div>
                    ))}
                </div>

                <div className="widget glass expert-widget">
                    <h3>🏆 Top Expert</h3>
                    <div className="expert-profile">
                        <div className="avatar expert">E</div>
                        <div>
                            <h4>Dr. Swaminathan</h4>
                            <p>Soil Scientist</p>
                        </div>
                    </div>
                </div>
            </aside>

            {/* Main Feed */}
            <main className="feed-section">
                <div className="create-post glass">
                    <h3>Ask the Community</h3>
                    <form onSubmit={handlePostSubmit}>
                        <textarea
                            placeholder="Describe your crop issue, ask about prices, or share tips..."
                            value={newQuery}
                            onChange={(e) => setNewQuery(e.target.value)}
                            required
                        ></textarea>
                        <div className="post-actions">
                            <button type="submit" className="btn btn-primary">
                                <Send size={16} /> Post Query
                            </button>
                        </div>
                    </form>
                </div>

                <div className="posts-list">
                    {posts.map(post => (
                        <div key={post.id || post._id} className={`post-card glass ${post.role === 'Expert' ? 'expert-post' : ''}`}>
                            <div className="post-header">
                                <div className={`avatar ${post.role === 'Expert' ? 'expert' : ''}`}>
                                    {post.user ? post.user[0] : 'U'}
                                </div>
                                <div className="user-info">
                                    <h4>
                                        {post.user}
                                        {post.role === 'Expert' && <span className="verified-badge"><Award size={12} /> Verified</span>}
                                    </h4>
                                    <span className="role">{post.role}</span>
                                </div>
                            </div>
                            <div className="post-content">
                                {post.content}
                            </div>
                            <div className="post-footer">
                                <button
                                    className="action-btn"
                                    onClick={() => handleLike(post.id || post._id)}
                                    title="Like post"
                                >
                                    <ThumbsUp size={16} /> {post.likes || 0}
                                </button>
                                <button className="action-btn">
                                    <MessageCircle size={16} /> {post.replies || 0} Replies
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </main>
        </div>
    );
}
