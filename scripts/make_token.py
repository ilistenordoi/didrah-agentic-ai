"""Create a random Didrah access token and its ACCESS_TOKEN_HASHES entry. Prints both; stores nothing."""
import hashlib, json, secrets, uuid
token = secrets.token_urlsafe(32)
owner = str(uuid.uuid4())
print("Paste this token into the app's access-token field:\n  " + token)
print("Put this line in .env.docker:\n  ACCESS_TOKEN_HASHES=" + json.dumps({hashlib.sha256(token.encode()).hexdigest(): owner}))
