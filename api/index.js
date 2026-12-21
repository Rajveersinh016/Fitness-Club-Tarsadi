/**
 * Fitness Club Tarsadi — Vercel Serverless Function Entry Point
 * Adapts the Express application for Vercel's serverless edge/lambda execution.
 */
'use strict';

const path = require('path');
// Load environment variables in serverless context if needed
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const app = require('../server/server');

module.exports = app;

