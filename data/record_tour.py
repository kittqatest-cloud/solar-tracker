"""Record the tour's texts (src/guide.ts) with a neural voice into public/audio/tour/. Needs: pip install edge-tts
Recordings already there are kept: delete a file to record it again."""
import asyncio, pathlib, re, sys
import edge_tts

root = pathlib.Path(__file__).resolve().parent.parent
out = root / "public" / "audio" / "tour"
out.mkdir(parents=True, exist_ok=True)
stops = re.findall(r'\{ id: "(\w+)", name: "[^"]+", text: "([^"]+)" \}', (root / "src" / "guide.ts").read_text(encoding="utf-8"))
gate = asyncio.Semaphore(3)

async def record(name: str, text: str) -> bool:
    target, part = out / f"{name}.mp3", out / f"{name}.part"
    if target.exists() and target.stat().st_size > 20_000:
        return True
    async with gate:
        for _ in range(60):  # the service often drops a connection
            try:
                await asyncio.wait_for(edge_tts.Communicate(text, "ru-RU-DmitryNeural", rate="-6%", pitch="-3Hz").save(str(part)), 25)
                part.replace(target)
                print(name, target.stat().st_size, flush=True)
                return True
            except Exception as e:
                print(name, "again:", type(e).__name__, flush=True)
                await asyncio.sleep(3)
    part.unlink(missing_ok=True)
    return False

async def main() -> None:
    done = await asyncio.gather(*(record(n, t) for n, t in stops))
    missing = [n for (n, _), ok in zip(stops, done) if not ok]
    sys.exit(f"not recorded: {', '.join(missing)}" if missing else 0)

asyncio.run(main())
