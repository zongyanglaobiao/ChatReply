import { openDatabase } from '../src/server/db/connection';
import { migrate,SCHEMA_VERSION } from '../src/server/db/migrate';
const db=openDatabase();
try {migrate(db);console.log('Migration complete: schema '+SCHEMA_VERSION);}finally{db.close();}
