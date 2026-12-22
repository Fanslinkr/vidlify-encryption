# Vidlify encryption

This repository contains the code that encrypts files and protects passwords on [Vidlify](https://vidlify.to), a file and video host. It is published so anyone can check what happens to their files and passwords instead of having to take our word for it.

Everything security relevant runs in your browser. The server only ever receives ciphertext, encrypted blobs and a login key that cannot be turned back into your password.

## What is in here

| File | What it does |
| --- | --- |
| `e2e.js` | File encryption and decryption, the key vault and the password handling for login forms |
| `e2e-sw.js` | Service worker that streams decrypted downloads and media to the browser without loading the whole file into memory |
| `app.js` | The upload page. The encryption part creates the file key and encrypts every chunk before it is uploaded |
| `pwauth.py` | How the server checks logins without ever seeing the password |
| `vault.py` | How the server stores the encrypted key vault |

The rest of the Vidlify server (billing, admin, video processing) is not part of this repository. It never handles keys or passwords.

## How it works

### 1. Encrypted files ("extra security")

When you upload with extra security turned on:

1. Your browser creates a random 128 bit key with `crypto.getRandomValues`.
2. The file is cut into chunks. Every chunk is encrypted with AES-GCM. The IV is the chunk number and the additional data is `ve1:<number>:<1 if last else 0>`, so chunks cannot be swapped, repeated or cut off without the decryption failing.
3. File name, type and size are encrypted as one more block.
4. Only the ciphertext is uploaded. The key is put into the link after the `#`. Browsers never send that part of a link to a server.

Anyone with the full link can decrypt the file in their browser. Without the key, the server and anyone else only see random bytes.

### 2. Your browser sends a login key instead of your password

From your password, the browser derives two values:

```
vault key = PBKDF2-SHA256(password, salt = "vidlify-vault-v1:" + lowercase username, 600000 iterations)
login key = "va1." + HMAC-SHA256(vault key, "vidlify-auth-v1")
```

* The **login key** is sent instead of your password. The server stores a hash of it and uses it to check your login.
* The **vault key** stays in your browser. It cannot be computed from the login key, because that would mean reversing HMAC-SHA256. The browser passes it to the next page after login through `sessionStorage`, uses it to open the vault and removes it. What the browser keeps is the master key of the vault (see 3).

Accounts created before this change still have a hash of the plain password. On their next login the browser sends the plain password one last time together with the new login key, and the server switches the account over right away.

With JavaScript turned off, the browser cannot do this step. The form then sends the plain password over HTTPS, the server derives the same login key from it (`login_key` in `pwauth.py`) and stores only the hash of that key.

### 3. Key vault: your file keys on every device

So you do not have to keep every link yourself, your browser can save the file keys in your account:

1. A random 256 bit master key is created in the browser.
2. The list of your file keys is encrypted with the master key (AES-GCM).
3. The master key is encrypted with your vault key (AES-GCM).
4. Only these two encrypted blobs are stored on the server.

When you log in on another device, the browser derives the vault key from your password, opens the master key and gets your file keys back. When you change your password, the browser locks the master key again with the new vault key. The file keys themselves stay the same.

## What the server can and cannot see

| The server sees | The server never sees |
| --- | --- |
| Encrypted file chunks | Your file keys |
| The encrypted name, type and size | File names and contents of encrypted files |
| A hash of your login key | Your password (except in the two cases described above) |
| The two encrypted vault blobs | Your vault key and master key |
| File sizes and upload times | |

## Limits, honestly

* **JavaScript has to be on.** Without it the login form sends the plain password to the server, see above.
* **Lost password and lost recovery code.** If you reset your password with the recovery code, the vault cannot be opened any more and is deleted. Keys that are still saved in one of your browsers are stored again from there. Keys that exist nowhere else are gone. Nobody can get them back, including us.
* **A web app trusts the code it is served.** If the Vidlify server were compromised, it could deliver changed JavaScript that reads your password. This is true for every encrypted web app. This repository and the checksums below let you check that the code you get is the published code.
* **Metadata.** We can see that you uploaded an encrypted file, how big it is and when.
* **No audit yet.** The code has not been reviewed by an outside security firm.

## Check the code you get

`CHECKSUMS.txt` lists the SHA-256 hash of every browser file for each release. To compare with what vidlify.to serves right now:

```sh
./verify.sh
```

On Windows (PowerShell):

```powershell
./verify.ps1
```

The scripts download the files from vidlify.to and compare their hashes with `CHECKSUMS.txt`.

## Found a problem?

Please do not open a public issue for security problems. Write to support@fanslinkr.solutions or use the contact form at https://vidlify.to/contact. See `SECURITY.md`.

## License

MIT, see `LICENSE`.
