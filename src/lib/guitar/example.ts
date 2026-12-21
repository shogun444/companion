// Keep the attachment preview and the reader input tied to the same asset.
export const tabExample = {
  chat: "tab-example",
  session: "99e92f854c65",
  url: "/examples/guitar-tab.png",
  name: "Fingerstyle practice.png",
  prompt: "Open this tab in Guitar Studio at 138 BPM. Show both frets and notes with the fretboard.",
};

export async function exampleSource() {
  const response = await fetch(tabExample.url);
  if (!response.ok) throw Error("Couldn’t load the example tab. Try again.");
  return {
    file: new File([await response.blob()], tabExample.name, { type: "image/png" }),
    prompt: tabExample.prompt,
  };
}
