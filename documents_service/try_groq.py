"""
try_groq.py: a stand-alone playground for the Groq API. Learn the call here, step by step,
without the rest of the service in the way. (ai_check.py does the same thing for real.)

Run from the project root, with the venv active:

    python -m documents_service.try_groq                       # 1. text only
    python -m documents_service.try_groq path/to/photo.jpg     # 2. text + an image, JSON answer

It reads GROQ_API_KEY (and GROQ_MODEL) from your .env file. Each run uses a little of your
free quota (~2,000 tokens with an image). Only send made-up documents: Groq is a third party.
"""

import base64
import json
import os
import sys

import groq
from dotenv import load_dotenv  # python-dotenv, installed with uvicorn[standard]

# STEP 1: the key. Never write it in code; read it from the environment.
# load_dotenv() copies the lines of .env into os.environ (it does NOT overwrite variables
# that are already set in your terminal).
load_dotenv()
api_key = os.environ.get("GROQ_API_KEY")
model = os.environ.get("GROQ_MODEL", "qwen/qwen3.8-27b")
if not api_key:
    sys.exit("No GROQ_API_KEY found. Put it in .env (see .env.example).")

# STEP 2: a client. It knows the address (https://api.groq.com/openai/v1) and adds the
# header "Authorization: Bearer <your key>" to every request for you.
#   timeout     -> give up on one attempt after 30 seconds
#   max_retries -> on 429 (rate limit) or 5xx, wait and try again this many times
client = groq.Groq(api_key=api_key, timeout=30, max_retries=2)


def text_only() -> None:
    """The smallest possible call: one message, one answer."""
    # STEP 3: the messages. A chat is a list of {"role", "content"}. "user" = what you ask.
    completion = client.chat.completions.create(
        model=model,
        messages=[{"role": "user", "content": "In one sentence: what is an insurance claim?"}],
        reasoning_effort="none",     # Qwen on Groq: answer directly, no long "thinking"
        max_completion_tokens=100,   # an upper limit on the answer's length (and cost)
    )
    # STEP 4: the answer is in choices[0].message.content. usage tells you the tokens spent.
    print("Answer:", completion.choices[0].message.content)
    print("Tokens:", completion.usage.prompt_tokens, "in,", completion.usage.completion_tokens, "out")


def with_image(path: str) -> None:
    """Text + a picture in ONE message, and a JSON answer we can use in code."""
    # STEP 3a: the picture as a data URL: the file's bytes, base64-encoded, inside the request.
    # (A public https:// URL to an image also works; our uploads aren't public, so we embed.)
    # Groq limits: max 3 images per request; base64 requests should stay small, so the real
    # service shrinks photos to 1600 px first (see ai_check.jpeg_data_url).
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    mime = "image/png" if path.lower().endswith(".png") else "image/jpeg"
    data_url = f"data:{mime};base64,{b64}"

    # STEP 3b: content becomes a LIST of parts: a "text" part and an "image_url" part.
    content = [
        {"type": "text", "text": (
            "Is this a document that could support a car insurance claim? "
            'Reply with JSON only: {"verdict": "VALID" or "INVALID" or "UNSURE", '
            '"document_type": "...", "reason": "one sentence"}'
        )},
        {"type": "image_url", "image_url": {"url": data_url}},
    ]

    # with_raw_response: same call, but we also get the HTTP response, so we can read the
    # rate-limit headers Groq sends back (handy for learning; ai_check.py doesn't need them).
    raw = client.chat.completions.with_raw_response.create(
        model=model,
        messages=[{"role": "user", "content": content}],
        response_format={"type": "json_object"},  # JSON mode: the reply is always valid JSON
        reasoning_effort="none",
        temperature=0.2,                          # low randomness: same input, same verdict
        max_completion_tokens=300,
    )
    completion = raw.parse()  # the normal completion object, like in text_only()

    # STEP 4: parse the JSON. Even in JSON mode, check the shape before trusting it.
    answer = json.loads(completion.choices[0].message.content)
    print("Verdict:", answer.get("verdict"))
    print("Type:   ", answer.get("document_type"))
    print("Reason: ", answer.get("reason"))
    print("Tokens: ", completion.usage.prompt_tokens, "in,", completion.usage.completion_tokens, "out")
    print("Tokens left this minute:", raw.headers.get("x-ratelimit-remaining-tokens"))
    print("Requests left today:    ", raw.headers.get("x-ratelimit-remaining-requests"))


if __name__ == "__main__":
    # STEP 5: errors. The SDK raises a different exception for each kind of failure.
    try:
        if len(sys.argv) > 1:
            with_image(sys.argv[1])
        else:
            text_only()
    except groq.AuthenticationError:
        print("401: the key is wrong or was deleted. Create a new one and update .env.")
    except groq.RateLimitError:
        print("429: too many requests or tokens this minute. Wait a minute and try again.")
    except groq.BadRequestError as error:
        print("400: Groq refused the request (wrong model name? image too big?):", error.message)
    except groq.APIConnectionError:
        print("Could not reach Groq (no internet, or it timed out).")
