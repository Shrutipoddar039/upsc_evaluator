import os


MODEL_NAME = os.getenv("MODEL_NAME", "claude-sonnet-5-5")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")
DATABASE_URL = os.getenv("DATABASE_URL")
MAX_IMAGES = int(os.getenv("MAX_IMAGES", "12"))
