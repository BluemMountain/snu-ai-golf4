require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(__dirname));

function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// Auth API: Member Login
app.post('/api/login', (req, res) => {
    const { password } = req.body || {};
    const memberPassword = process.env.MEMBER_PASSWORD;

    if (!memberPassword) {
        return res.status(503).json({ success: false, message: 'Server auth is not configured' });
    }

    if (safeEqual(password, memberPassword)) {
        res.json({ success: true });
    } else {
        res.status(401).json({ success: false, message: 'Invalid password' });
    }
});

// Auth API: Admin Login
app.post('/api/admin-login', (req, res) => {
    const { password } = req.body || {};
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminPassword) {
        return res.status(503).json({ success: false, message: 'Server admin auth is not configured' });
    }

    if (safeEqual(password, adminPassword)) {
        res.json({ success: true });
    } else {
        res.status(401).json({ success: false, message: 'Invalid admin password' });
    }
});

const supabase = require('./supabaseClient');

// API: Get all RSVPs (requires SUPABASE_SERVICE_ROLE_KEY when RLS is enabled)
app.get('/api/rsvps', async (req, res) => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return res.status(503).json({
            error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server when RLS is enabled'
        });
    }
    const { data, error } = await supabase.from('rsvps').select('*');
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

// API: Submit RSVP (requires SUPABASE_SERVICE_ROLE_KEY when RLS is enabled)
app.post('/api/rsvp', async (req, res) => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return res.status(503).json({
            error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server when RLS is enabled'
        });
    }
    const { name, phone, month, status, date, iswaiting } = req.body || {};

    if (!name || !month || !status) {
        return res.status(400).json({ error: 'Missing required fields' });
    }

    const { error } = await supabase.from('rsvps').insert([{
        name,
        phone,
        month,
        date,
        status,
        iswaiting: iswaiting || false
    }]);

    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true, message: 'RSVP saved to Supabase' });
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    console.log(`Admin Page: http://localhost:${PORT}/admin.html`);
});
