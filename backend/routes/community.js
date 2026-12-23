const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const Post = require('../models/Post');

const OFFLINE_FILE = path.join(__dirname, '../data/community_posts.json');

const INITIAL_SAMPLE_POSTS = [
    { id: 'sample_1', user: "Dr. A. Swaminathan", role: "Expert", content: "To prevent root rot in tomatoes during monsoon, ensure raised beds are at least 15cm high. Also, apply Trichoderma viride.", likes: 142, replies: 12, createdAt: new Date(Date.now() - 3600000 * 2).toISOString() },
    { id: 'sample_2', user: "Rajesh Farmer", role: "Farmer", content: "My wheat leaves are turning yellow at the tips. Is this water stress or a disease? I watered them 2 days ago.", likes: 8, replies: 5, createdAt: new Date(Date.now() - 3600000 * 4).toISOString() },
    { id: 'sample_3', user: "Kissan Seva Kendra", role: "Expert", content: "⚠️ ALERT: Fall Armyworm detected in local maize crops. Check your fields early morning for larvae.", likes: 89, replies: 24, createdAt: new Date(Date.now() - 3600000 * 6).toISOString() },
    { id: 'sample_4', user: "Vikram Singh", role: "Farmer", content: "Success story! I switched to organic neem spray for my Brinjal crop and the borer attack has reduced by 90%. Happy to share formula.", likes: 56, replies: 18, createdAt: new Date(Date.now() - 3600000 * 8).toISOString() },
    { id: 'sample_5', user: "Amit Kumar", role: "Farmer", content: "What is the current mandi price for Onion in Nashik? Hearing rumors of a price drop.", likes: 12, replies: 7, createdAt: new Date(Date.now() - 3600000 * 12).toISOString() },
    { id: 'sample_6', user: "Dr. Priya Sharma", role: "Expert", content: "For late blight in potatoes, spray Mancozeb 75% WP @ 2.5g/liter. Repeat every 7-10 days. Remove infected plants immediately.", likes: 78, replies: 15, createdAt: new Date(Date.now() - 3600000 * 16).toISOString() },
    { id: 'sample_7', user: "Suresh Patel", role: "Farmer", content: "Just installed drip irrigation in my 2-acre cotton field. Water consumption reduced by 60%! Best investment ever 💧", likes: 134, replies: 32, createdAt: new Date(Date.now() - 3600000 * 20).toISOString() },
    { id: 'sample_8', user: "Meena Devi", role: "Farmer", content: "Can anyone suggest good quality hybrid tomato seeds for summer planting? Looking for heat-resistant varieties.", likes: 23, replies: 11, createdAt: new Date(Date.now() - 3600000 * 24).toISOString() },
    { id: 'sample_9', user: "Dr. Kumar Patel", role: "Expert", content: "Reminder: Soil testing is crucial before applying fertilizers. Over-fertilization harms both crops and soil health. Get your soil tested at nearest Krishi Vigyan Kendra.", likes: 95, replies: 8, createdAt: new Date(Date.now() - 3600000 * 28).toISOString() }
];

function getOfflinePosts() {
    try {
        if (!fs.existsSync(OFFLINE_FILE)) {
            const dir = path.dirname(OFFLINE_FILE);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(OFFLINE_FILE, JSON.stringify(INITIAL_SAMPLE_POSTS, null, 2), 'utf8');
            return INITIAL_SAMPLE_POSTS;
        }
        const data = fs.readFileSync(OFFLINE_FILE, 'utf8');
        const parsed = JSON.parse(data);
        return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_SAMPLE_POSTS;
    } catch (err) {
        console.error('Error reading offline posts:', err);
        return INITIAL_SAMPLE_POSTS;
    }
}

function saveOfflinePosts(posts) {
    try {
        const dir = path.dirname(OFFLINE_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(OFFLINE_FILE, JSON.stringify(posts, null, 2), 'utf8');
    } catch (err) {
        console.error('Error saving offline posts:', err);
    }
}

// Get all community posts
router.get('/posts', async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
        const posts = getOfflinePosts();
        return res.json({ success: true, posts, offline: true });
    }
    try {
        const posts = await Post.find().sort({ createdAt: -1 }).maxTimeMS(2000);
        if (!posts || posts.length === 0) {
            const offlinePosts = getOfflinePosts();
            return res.json({ success: true, posts: offlinePosts });
        }
        res.json({ success: true, posts });
    } catch (error) {
        console.error('Error fetching posts:', error.message);
        const posts = getOfflinePosts();
        res.json({ success: true, posts, offline: true });
    }
});

// Create a new post
router.post('/posts', async (req, res) => {
    try {
        const { id, user, role, content } = req.body;

        if (!user || !content) {
            return res.status(400).json({ success: false, error: 'User and content are required' });
        }

        const newPostData = {
            id: id || ('post_' + Date.now()),
            user,
            role: role || 'Farmer',
            content,
            likes: 0,
            replies: 0,
            createdAt: new Date().toISOString()
        };

        if (mongoose.connection.readyState !== 1) {
            const existing = getOfflinePosts();
            const updated = [newPostData, ...existing];
            saveOfflinePosts(updated);
            return res.status(201).json({ success: true, post: newPostData, offline: true });
        }

        const post = new Post({
            user,
            role: role || 'Farmer',
            content,
            likes: 0,
            replies: 0,
        });

        await post.save();
        res.status(201).json({ success: true, post });
    } catch (error) {
        console.error('Error creating post:', error);
        res.status(500).json({ success: false, error: 'Failed to create post' });
    }
});

// Like a post
router.post('/posts/:id/like', async (req, res) => {
    try {
        const postId = req.params.id;

        if (mongoose.connection.readyState !== 1) {
            const existing = getOfflinePosts();
            let found = null;
            const updated = existing.map(p => {
                if ((p.id || p._id) === postId) {
                    found = { ...p, likes: (p.likes || 0) + 1 };
                    return found;
                }
                return p;
            });
            if (found) {
                saveOfflinePosts(updated);
                return res.json({ success: true, post: found, offline: true });
            }
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        const post = await Post.findById(postId);
        if (!post) {
            return res.status(404).json({ success: false, error: 'Post not found' });
        }

        post.likes += 1;
        await post.save();

        res.json({ success: true, post });
    } catch (error) {
        console.error('Error liking post:', error);
        res.status(500).json({ success: false, error: 'Failed to like post' });
    }
});

module.exports = router;
