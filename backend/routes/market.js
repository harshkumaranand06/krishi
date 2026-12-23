const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const Product = require('../models/Product');

const OFFLINE_FILE = path.join(__dirname, '../data/products.json');

// Helper to get offline products
function getOfflineProducts() {
    try {
        if (!fs.existsSync(OFFLINE_FILE)) {
            return [];
        }
        const data = fs.readFileSync(OFFLINE_FILE, 'utf8');
        return JSON.parse(data);
    } catch (err) {
        console.error('Error reading offline products:', err);
        return [];
    }
}

// Helper to save offline products
function saveOfflineProducts(products) {
    try {
        const dir = path.dirname(OFFLINE_FILE);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(OFFLINE_FILE, JSON.stringify(products, null, 2), 'utf8');
    } catch (err) {
        console.error('Error saving offline products:', err);
    }
}

// Get all products
router.get('/products', async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
        const offlineProducts = getOfflineProducts();
        return res.json({ success: true, products: offlineProducts, offline: true });
    }
    try {
        const { category } = req.query;
        const filter = category && category !== 'All' ? { category } : {};

        const products = await Product.find(filter).sort({ createdAt: -1 }).maxTimeMS(2000);
        res.json({ success: true, products });
    } catch (error) {
        console.error('Error fetching products:', error.message);
        const offlineProducts = getOfflineProducts();
        res.json({ success: true, products: offlineProducts, offline: true });
    }
});

// Create a new product listing
router.post('/products', async (req, res) => {
    try {
        const { id, name, category, price, seller, type, image } = req.body;

        if (!name || !category || !price || !seller) {
            return res.status(400).json({
                success: false,
                error: 'Name, category, price, and seller are required'
            });
        }

        const newProdData = {
            id: id || ('prod_' + Date.now()),
            name,
            category,
            price,
            seller,
            type: type || 'sell',
            image: image || '',
            createdAt: new Date().toISOString()
        };

        if (mongoose.connection.readyState !== 1) {
            // Save to offline persistent file
            const existing = getOfflineProducts();
            const updated = [newProdData, ...existing];
            saveOfflineProducts(updated);
            return res.status(201).json({ success: true, product: newProdData, offline: true });
        }

        const product = new Product({
            name,
            category,
            price,
            seller,
            type: type || 'sell',
            image: image || '',
        });

        await product.save();
        res.status(201).json({ success: true, product });
    } catch (error) {
        console.error('Error creating product:', error);
        res.status(500).json({ success: false, error: 'Failed to create product' });
    }
});

module.exports = router;
