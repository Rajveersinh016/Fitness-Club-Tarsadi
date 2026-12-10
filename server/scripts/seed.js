const fs = require('fs').promises;
const path = require('path');

async function seed() {
  const seedPath = path.join(__dirname, '../../data/test-users.json');
  const dbPath = path.join(__dirname, '../../data/db.json');

  try {
    const data = await fs.readFile(seedPath, 'utf8');
    await fs.mkdir(path.dirname(dbPath), { recursive: true });
    await fs.writeFile(dbPath, data);
    console.log('✅ Successfully seeded real-user testing data into data/db.json!');
  } catch (err) {
    console.error('❌ Failed to seed testing data:', err);
    process.exit(1);
  }
}

seed();
