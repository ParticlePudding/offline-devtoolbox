'use strict';
// ツール登録（表示順）

const CATEGORIES = [
  { id: 'data', label: 'データ変換' },
  { id: 'binary', label: 'バイナリ・ネットワーク' },
  { id: 'debug', label: '検証・デバッグ' },
  { id: 'time', label: '日時・生成' },
];

const TOOLS = [
  require('./json.js'), require('./convert.js'), require('./encode.js'), require('./textcase.js'), require('./lines.js'),
  require('./hexdump.js'), require('./numbase.js'), require('./hash.js'), require('./cidr.js'),
  require('./regex.js'), require('./diff.js'), require('./jwt.js'),
  require('./time.js'), require('./cron.js'), require('./uuid.js'), require('./password.js'),
];

module.exports = { CATEGORIES, TOOLS };
