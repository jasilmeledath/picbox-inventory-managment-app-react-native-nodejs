const mongoose = require('mongoose');
const logger = require('../config/logger');

// Secrets never leave the server, even in a backup
const EXCLUDED_COLLECTIONS = ['credentials']; // encrypted personal credentials (module removed)
const SECRET_FIELDS = { users: { passwordHash: 0, refreshToken: 0 } };

/**
 * Every collection in the database, read straight from MongoDB.
 * (except secrets, see above). Not tied to the app's models, so data from removed modules
 * (employees, jobs, products, payments) is still backed up.
 */
async function listCollections() {
  const db = mongoose.connection.db;
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  return collections
    .map((c) => c.name)
    .filter((name) => !name.startsWith('system.') && !EXCLUDED_COLLECTIONS.includes(name))
    .sort();
}

/**
 * @desc    Download the whole database as JSON
 * @route   GET /api/backup/download
 * @access  Private
 */
async function downloadBackup(req, res) {
  try {
    const db = mongoose.connection.db;
    const names = await listCollections();
    const data = {};
    const record_counts = {};

    for (const name of names) {
      data[name] = await db.collection(name)
        .find({}, { projection: SECRET_FIELDS[name] || {} })
        .toArray();
      record_counts[name] = data[name].length;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const filename = `picbox_backup_${timestamp}.json`;

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.json({
      metadata: {
        backup_date: new Date().toISOString(),
        backup_version: '2.0.0',
        database_name: db.databaseName,
        total_collections: names.length,
        total_records: Object.values(record_counts).reduce((a, b) => a + b, 0),
        record_counts
      },
      data
    });

    logger.info(`Backup generated: ${filename} ${JSON.stringify(record_counts)}`);
  } catch (error) {
    logger.error('Database backup error:', error);
    res.status(500).json({ success: false, message: 'Error generating backup', error: error.message });
  }
}

/**
 * @desc    Record counts per collection, without the data
 * @route   GET /api/backup/info
 * @access  Private
 */
async function getBackupInfo(req, res) {
  try {
    const db = mongoose.connection.db;
    const names = await listCollections();
    const collections = {};
    for (const name of names) {
      collections[name] = await db.collection(name).countDocuments({});
    }

    res.json({
      success: true,
      data: {
        total_collections: names.length,
        total_records: Object.values(collections).reduce((a, b) => a + b, 0),
        collections,
        last_checked: new Date().toISOString()
      }
    });
  } catch (error) {
    logger.error('Get backup info error:', error);
    res.status(500).json({ success: false, message: 'Error retrieving backup information', error: error.message });
  }
}

module.exports = { downloadBackup, getBackupInfo };
