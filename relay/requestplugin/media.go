package requestplugin

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"runtime"
	"strings"
	"sync"

	"github.com/MoeForge/moego/webp"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/requestpatch"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/tidwall/gjson"
	"golang.org/x/image/draw"
	"golang.org/x/image/riff"
	"golang.org/x/image/vp8"
	"golang.org/x/image/vp8l"
	_ "golang.org/x/image/webp"
	"golang.org/x/sync/semaphore"
)

// Limits of media.reencode.
const (
	maxReencodeBytes  = 20 << 20
	maxReencodePixels = 40_000_000
)

type imageReencodePool struct {
	slots  *semaphore.Weighted
	encode func(context.Context, inlineMedia, requestpatch.Effect) ([]requestpatch.Operation, *relaycommon.RequestPluginMediaChange, error)
}

var processImageEncoders = sync.OnceValue(func() *imageReencodePool {
	limit := common.GetEnvOrDefault("IMAGE_REENCODE_CONCURRENCY", 0)
	if limit <= 0 {
		limit = runtime.GOMAXPROCS(0)
	}
	return &imageReencodePool{slots: semaphore.NewWeighted(int64(limit)), encode: reencodeMedia}
})

// inlineMedia describes one inline base64 media string detected in a JSON body:
// a base64 data URL, Claude base64 source data, Gemini inlineData/inline_data
// data, or Chat input_audio data.
type inlineMedia struct {
	path     string
	mimePath string
	mime     string
	data     string
	filename string
	audio    bool
}

// size returns the decoded byte length of the base64 payload.
func (m inlineMedia) size() int {
	if len(m.data) == 0 {
		return 0
	}
	return len(m.data)*3/4 - strings.Count(m.data[max(0, len(m.data)-2):], "=")
}

// dimensions reads image pixel dimensions from the encoded header; returns 0, 0
// when the media is not a supported image format.
func (m inlineMedia) dimensions() (int, int) {
	if !strings.HasPrefix(m.mime, "image/") {
		return 0, 0
	}
	cfg, _, err := image.DecodeConfig(base64.NewDecoder(base64.StdEncoding, strings.NewReader(m.data)))
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}

// scanMedia scans a JSON body for inline base64 media and returns a JS-safe view
// with each payload replaced by "[media:N]" plus metadata for req.media.
// Original bytes are never mutated; patches are applied to the original body.
func scanMedia(body []byte) ([]byte, []inlineMedia) {
	if !bytes.Contains(body, []byte("base64")) &&
		!bytes.Contains(body, []byte("nlineData")) &&
		!bytes.Contains(body, []byte("nline_data")) &&
		!bytes.Contains(body, []byte("input_audio")) {
		return body, nil
	}
	var view bytes.Buffer
	view.Grow(len(body))
	var media []inlineMedia
	walkMedia(gjson.ParseBytes(body), "", "", &view, &media)
	if len(media) == 0 {
		return body, nil
	}
	return view.Bytes(), media
}

func walkMedia(value gjson.Result, pointer, key string, view *bytes.Buffer, media *[]inlineMedia) {
	switch {
	case value.IsObject():
		mimeMember := ""
		if value.Get("type").Str == "base64" && value.Get("media_type").Type == gjson.String {
			mimeMember = "media_type"
		} else if key == "inlineData" || key == "inline_data" {
			for _, name := range []string{"mimeType", "mime_type"} {
				if value.Get(name).Type == gjson.String {
					mimeMember = name
				}
			}
		} else if key == "input_audio" && value.Get("format").Type == gjson.String {
			mimeMember = "format"
		}
		view.WriteByte('{')
		first := true
		own := len(*media)
		filename := ""
		value.ForEach(func(name, member gjson.Result) bool {
			if !first {
				view.WriteByte(',')
			}
			first = false
			view.WriteString(name.Raw)
			view.WriteByte(':')
			memberPointer := pointer + "/" + escapePointer(name.String())
			if mimeMember != "" && name.String() == "data" && member.Type == gjson.String {
				item := inlineMedia{
					path:     memberPointer,
					mimePath: pointer + "/" + mimeMember,
					mime:     value.Get(mimeMember).Str,
					data:     member.Str,
				}
				if mimeMember == "format" {
					item.mimePath, item.mime, item.audio = "", "audio/"+strings.ToLower(item.mime), true
				}
				writePlaceholder(view, media, item)
				return true
			}
			if name.String() == "filename" && member.Type == gjson.String {
				filename = member.Str
			}
			walkMedia(member, memberPointer, name.String(), view, media)
			return true
		})
		view.WriteByte('}')
		for index := own; filename != "" && index < len(*media); index++ {
			if item := &(*media)[index]; strings.LastIndexByte(item.path, '/') == len(pointer) && strings.HasPrefix(item.path, pointer) {
				item.filename = filename
			}
		}
	case value.IsArray():
		view.WriteByte('[')
		index := 0
		value.ForEach(func(_, item gjson.Result) bool {
			if index > 0 {
				view.WriteByte(',')
			}
			walkMedia(item, fmt.Sprintf("%s/%d", pointer, index), "", view, media)
			index++
			return true
		})
		view.WriteByte(']')
	case value.Type == gjson.String:
		if header, data, found := strings.Cut(value.Str, ","); found && strings.HasPrefix(header, "data:") && strings.HasSuffix(header, ";base64") {
			mime, _, _ := strings.Cut(strings.TrimPrefix(header, "data:"), ";")
			writePlaceholder(view, media, inlineMedia{path: pointer, mime: mime, data: data})
			return
		}
		view.WriteString(value.Raw)
	default:
		view.WriteString(value.Raw)
	}
}

func writePlaceholder(view *bytes.Buffer, media *[]inlineMedia, item inlineMedia) {
	fmt.Fprintf(view, `"[media:%d]"`, len(*media))
	*media = append(*media, item)
}

func escapePointer(token string) string {
	return strings.ReplaceAll(strings.ReplaceAll(token, "~", "~0"), "/", "~1")
}

type mediaReencodeResult struct {
	ops    []requestpatch.Operation
	change *relaycommon.RequestPluginMediaChange
	err    error
}

func (p *imageReencodePool) reencode(ctx context.Context, media []inlineMedia, effects []requestpatch.Effect) []mediaReencodeResult {
	results := make([]mediaReencodeResult, len(effects))
	admission, stop := context.WithCancel(ctx)
	defer stop()
	var workers sync.WaitGroup
	for i, effect := range effects {
		item := media[effect.Media]
		if item.size() > maxReencodeBytes {
			continue
		}
		if err := p.slots.Acquire(admission, 1); err != nil {
			results[i].err = err
			break
		}
		result := &results[i]
		encode := func() {
			defer func() {
				if recover() != nil {
					result.err = fmt.Errorf("media %s cannot be encoded", item.path)
				}
				if result.err != nil {
					stop()
				}
				p.slots.Release(1)
			}()
			result.ops, result.change, result.err = p.encode(ctx, item, effect)
		}
		if i == len(effects)-1 {
			encode()
		} else {
			workers.Add(1)
			go func() {
				defer workers.Done()
				encode()
			}()
		}
	}
	workers.Wait()
	return results
}

func reencodeMedia(ctx context.Context, item inlineMedia, effect requestpatch.Effect) ([]requestpatch.Operation, *relaycommon.RequestPluginMediaChange, error) {
	raw, err := base64.StdEncoding.DecodeString(item.data)
	if err != nil {
		return nil, nil, fmt.Errorf("media %s is not valid base64", item.path)
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, nil, fmt.Errorf("media %s is not a jpeg, png, gif or webp image", item.path)
	}
	if int64(config.Width)*int64(config.Height) > maxReencodePixels || (format == "gif" && gifAnimated(raw)) {
		return nil, nil, nil
	}
	if format == "webp" {
		if width, height, err := webpFrameSize(raw); err != nil || width != config.Width || height != config.Height {
			return nil, nil, fmt.Errorf("media %s cannot be decoded", item.path)
		}
	}
	if err = ctx.Err(); err != nil {
		return nil, nil, err
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, nil, fmt.Errorf("media %s cannot be decoded", item.path)
	}
	bounds := img.Bounds()
	if longest := max(bounds.Dx(), bounds.Dy()); effect.MaxSide > 0 && longest > effect.MaxSide {
		width := max(1, bounds.Dx()*effect.MaxSide/longest)
		height := max(1, bounds.Dy()*effect.MaxSide/longest)
		scaled := image.NewNRGBA(image.Rect(0, 0, width, height))
		draw.CatmullRom.Scale(scaled, scaled.Bounds(), img, bounds, draw.Src, nil)
		img = scaled
	}
	opaque, known := img.(interface{ Opaque() bool })
	transparent := !known || !opaque.Opaque()
	target := effect.Format
	if target == "auto" {
		target = "jpeg"
		if transparent {
			target = "png"
		}
	}
	if err = ctx.Err(); err != nil {
		return nil, nil, err
	}
	var encoded bytes.Buffer
	switch target {
	case "jpeg":
		if transparent {
			canvas := image.NewRGBA(img.Bounds())
			draw.Draw(canvas, canvas.Bounds(), image.White, image.Point{}, draw.Src)
			draw.Draw(canvas, canvas.Bounds(), img, img.Bounds().Min, draw.Over)
			img = canvas
		}
		quality := effect.Quality
		if quality == 0 {
			quality = jpeg.DefaultQuality
		}
		err = jpeg.Encode(&encoded, img, &jpeg.Options{Quality: quality})
	case "png":
		err = png.Encode(&encoded, img)
	case "webp":
		err = webp.Encode(&encoded, img)
	default:
		return nil, nil, fmt.Errorf("format %q is not supported", effect.Format)
	}
	if err != nil {
		return nil, nil, fmt.Errorf("media %s cannot be encoded as %s", item.path, target)
	}
	if encoded.Len() >= len(raw) {
		return nil, nil, nil
	}

	mime := "image/" + target
	payload := base64.StdEncoding.EncodeToString(encoded.Bytes())
	if item.mimePath == "" {
		payload = "data:" + mime + ";base64," + payload
	}
	value, err := common.Marshal(payload)
	if err != nil {
		return nil, nil, err
	}
	ops := []requestpatch.Operation{{Op: "replace", Path: item.path, Value: value}}
	if item.mimePath != "" {
		mimeValue, err := common.Marshal(mime)
		if err != nil {
			return nil, nil, err
		}
		ops = append(ops, requestpatch.Operation{Op: "replace", Path: item.mimePath, Value: mimeValue})
	}
	return ops, &relaycommon.RequestPluginMediaChange{
		From:     relaycommon.RequestPluginMediaForm{Mime: item.mime, Bytes: len(raw)},
		To:       relaycommon.RequestPluginMediaForm{Mime: mime, Bytes: encoded.Len()},
		Lossless: target != "jpeg",
	}, nil
}

func webpFrameSize(data []byte) (int, int, error) {
	_, chunks, err := riff.NewReader(bytes.NewReader(data))
	if err != nil {
		return 0, 0, err
	}
	for {
		id, length, chunk, err := chunks.Next()
		if err != nil {
			return 0, 0, err
		}
		switch id {
		case riff.FourCC{'V', 'P', '8', ' '}:
			decoder := vp8.NewDecoder()
			decoder.Init(chunk, int(length))
			header, err := decoder.DecodeFrameHeader()
			return header.Width, header.Height, err
		case riff.FourCC{'V', 'P', '8', 'L'}:
			config, err := vp8l.DecodeConfig(chunk)
			return config.Width, config.Height, err
		}
	}
}

func gifAnimated(data []byte) bool {
	if len(data) < 13 {
		return false
	}
	position := 13
	if data[10]&0x80 != 0 {
		position += 3 << (data[10]&7 + 1)
	}
	frames := 0
	for position < len(data) {
		switch data[position] {
		case 0x21:
			position += 2
		case 0x2C:
			if frames++; frames > 1 {
				return true
			}
			if position+10 > len(data) {
				return false
			}
			flags := data[position+9]
			position += 10
			if flags&0x80 != 0 {
				position += 3 << (flags&7 + 1)
			}
			position++
		default:
			return false
		}
		for position < len(data) && data[position] != 0 {
			position += int(data[position]) + 1
		}
		position++
	}
	return false
}
