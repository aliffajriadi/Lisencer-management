'use strict';

const express = require('express');
const router = express.Router();
const { checkGet, checkPost, redeemGet, redeemCheckPost, redeemPost, rawFile } = require('../controllers/publicController');
const manageRoutes = require('./manage');

router.get('/', (req, res) => res.redirect('/check'));
router.get('/check', checkGet);
router.post('/check', checkPost);
router.get('/redeem', redeemGet);
router.post('/redeem/check', redeemCheckPost);
router.post('/redeem', redeemPost);
router.get('/panduan', (req, res) => res.render('public/panduan'));
router.get('/raw/:id', rawFile);
router.use('/manage', manageRoutes);

module.exports = router;
