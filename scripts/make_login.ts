// Reads a login ID and a password from standard input, two lines, and prints the line the website keeps. Used by "Set Up Owner Login.command".
import {makeLogin} from '../server/login';
const [id = '', password = ''] = (await Bun.stdin.text()).split('\n');
if (!id.trim() || password.length < 12) { console.error('An ID and a password of at least 12 characters are needed'); process.exit(1); }
process.stdout.write(await makeLogin(id, password));
