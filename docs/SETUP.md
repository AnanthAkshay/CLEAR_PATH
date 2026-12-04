# CLEAR_PATH setup

Use an isolated Python environment and a Node.js installation compatible with the checked-in Next.js lockfile. The final verification used Python 3.14.3 on Windows. Other operating systems and package versions may require different optional wheels.

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m pytest -q
python -m uvicorn clearpath.api.server:app --host 127.0.0.1 --port 8000
```

On Linux or macOS, activate with `source .venv/bin/activate`. From `web/`, use `npm ci`, `npm run typecheck`, `npm run build` and either `npm run dev` or `npm start` following a production build. To change the backend origin, copy `web/.env.example` to `web/.env.local` and rebuild production assets. The API docs are served at `http://127.0.0.1:8000/docs`. Run `python -m streamlit run streamlit_app.py` for the separate Streamlit console.

| Variable | Use |
|---|---|
| `CLEARPATH_SECRET` | Server HMAC key. The published local demo key is for loopback simulation. Use a separate secret and trusted signer for any shared deployment. Never set a signing secret in a public frontend variable. |
| `ALLOWED_ORIGINS`, `ALLOWED_ORIGIN_REGEX` | Comma-separated origins and optional origin regex for FastAPI CORS. |
| `FRONTEND_URL` | Frontend link in the API overview. |
| `NEXT_PUBLIC_API_BASE` | Browser-accessible API origin. Defaults to `http://127.0.0.1:8000`. |
| `NEXT_PUBLIC_USE_MOCK` | Set to `true` to force the in-memory UI demo. Unreachable APIs can fall back for reads. Failed live mutations surface an error. |
| `CLEARPATH_BENCHMARK_DIR` | Directory containing recorded `summary.json` and `manifest.json` for `/evaluation`. Default is `experiments/phase05-quick`. |
| `CLEARPATH_PPO_CHECKPOINT` | Operator-provided trusted MaskablePPO ZIP. Required for `policy=ppo`. |
| `SUMO_HOME` | Optional path to a local SUMO installation. See [SUMO setup](SUMO.md). |

`clearpath/config.py` holds simulator parameters. `clearpath/scenarios/traffic.py` defines the traffic presets. Reward and priority configuration live in `clearpath/rl/rewards.py` and `clearpath/priority.py). `render.yaml` starts the default custom-simulator API. Optional requirements are in `requirements-ppo.txt` and `requirements-sumo.txt`. Follow [PPO](PPO.md) for CPU PyTorch and [SUMO](SUMO.md) for binary installation. Neither optional stack is needed to start the default application.

Write training and benchmark outputs to a new directory under `experiments/`. See [evaluation commands](EVALUATION.md) and the [presentation demo](PRESENTATION_GUIDE.md).
