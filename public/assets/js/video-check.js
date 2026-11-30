/* JudgeIP — 本地视频参数验真（纯浏览器本地解析 MP4/MOV ISO BMFF 与 WebM/MKV EBML 容器头 + HTML5 video 交叉校验）。
   零上传，大文件仅按需 slice 读取容器头，不加载整段音视频流；导出 window.JudgeVideoCheck 供单测覆盖。 */
(function () {
  'use strict';

  var T = function (zh, en) { return window.T ? window.T(zh, en) : zh; };

  function readAscii(view, offset, len) {
    var out = '';
    var end = Math.min(view.byteLength, offset + len);
    for (var i = offset; i < end; i++) {
      out += String.fromCharCode(view.getUint8(i));
    }
    return out;
  }

  function readUint64(view, offset) {
    var hi = view.getUint32(offset);
    var lo = view.getUint32(offset + 4);
    return hi * 4294967296 + lo;
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) {
      var t = a % b;
      a = b;
      b = t;
    }
    return a || 1;
  }

  function formatAspect(w, h) {
    if (!w || !h) return '--';
    var ratio = w / h;
    var common = [
      [16, 9], [9, 16], [4, 3], [3, 4], [1, 1], [21, 9], [2, 1], [3, 2], [2, 3]
    ];
    for (var i = 0; i < common.length; i++) {
      if (Math.abs(ratio - common[i][0] / common[i][1]) < 0.025) {
        return common[i][0] + ':' + common[i][1];
      }
    }
    var g = gcd(w, h);
    return Math.round(w / g) + ':' + Math.round(h / g);
  }

  function resolutionTier(w, h) {
    var shortSide = Math.min(w || 0, h || 0);
    var longSide = Math.max(w || 0, h || 0);
    if (shortSide >= 2160 || longSide >= 3840) return '4K UHD (2160p)';
    if (shortSide >= 1440 || longSide >= 2560) return '2K QHD (1440p)';
    if (shortSide >= 1080 || longSide >= 1920) return '1080p Full HD';
    if (shortSide >= 720 || longSide >= 1280) return '720p HD';
    if (shortSide >= 480) return '480p SD';
    if (shortSide > 0) return shortSide + 'p';
    return T('未知规格', 'Unknown');
  }

  function formatDuration(sec) {
    if (!isFinite(sec) || sec <= 0) return '--';
    var mins = Math.floor(sec / 60);
    var rem = sec - mins * 60;
    if (mins >= 60) {
      var hrs = Math.floor(mins / 60);
      mins = mins % 60;
      return hrs + ':' + String(mins).padStart(2, '0') + ':' + rem.toFixed(1).padStart(4, '0');
    }
    if (mins > 0) return mins + ':' + rem.toFixed(1).padStart(4, '0');
    return sec.toFixed(2) + ' s';
  }

  function formatBitrate(bps) {
    if (!isFinite(bps) || bps <= 0) return '--';
    if (bps >= 1000000) return (bps / 1000000).toFixed(2) + ' Mbps';
    return Math.round(bps / 1000) + ' Kbps';
  }

  function formatFileSize(bytes) {
    if (!isFinite(bytes) || bytes < 0) return '--';
    if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + ' MB';
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return bytes + ' B';
  }

  var FOURCC_MAP = {
    avc1: 'H.264 / AVC (avc1)',
    avc3: 'H.264 / AVC (avc3)',
    hvc1: 'H.265 / HEVC (hvc1)',
    hev1: 'H.265 / HEVC (hev1)',
    av01: 'AV1 (av01)',
    vp09: 'VP9 (vp09)',
    vp08: 'VP8 (vp08)',
    mp4v: 'MPEG-4 Visual (mp4v)',
    apch: 'Apple ProRes 422 HQ (apch)',
    apcn: 'Apple ProRes 422 (apcn)',
    apcs: 'Apple ProRes 422 LT (apcs)',
    ap4h: 'Apple ProRes 4444 (ap4h)',
    mp4a: 'AAC (mp4a)',
    Opus: 'Opus',
    'ac-3': 'Dolby AC-3 (ac-3)',
    'ec-3': 'Dolby E-AC-3 (ec-3)',
    fLaC: 'FLAC',
    lpcm: 'Linear PCM (lpcm)',
    sowt: 'PCM Little-Endian (sowt)',
    twos: 'PCM Big-Endian (twos)'
  };

  function friendlyCodec(code) {
    if (!code) return '';
    if (FOURCC_MAP[code]) return FOURCC_MAP[code];
    var mkvMap = {
      'V_VP9': 'VP9 (V_VP9)',
      'V_VP8': 'VP8 (V_VP8)',
      'V_AV1': 'AV1 (V_AV1)',
      'V_MPEG4/ISO/AVC': 'H.264 / AVC',
      'V_MPEGH/ISO/HEVC': 'H.265 / HEVC',
      'A_OPUS': 'Opus (A_OPUS)',
      'A_VORBIS': 'Vorbis (A_VORBIS)',
      'A_AAC': 'AAC (A_AAC)',
      'A_FLAC': 'FLAC (A_FLAC)',
      'A_AC3': 'Dolby AC-3'
    };
    return mkvMap[code] || code;
  }

  /* 扫描 ISO BMFF 子 box 列表 */
  function iterBoxes(view, start, end, onBox) {
    var pos = start;
    while (pos + 8 <= end) {
      var size = view.getUint32(pos);
      var type = readAscii(view, pos + 4, 4);
      var headerLen = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = readUint64(view, pos + 8);
        headerLen = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < headerLen || pos + size > end) break;
      onBox(type, pos + headerLen, pos + size, pos);
      pos += size;
    }
  }

  function extractPrintableTag(view, start, end) {
    var out = '';
    for (var i = start; i < end && out.length < 120; i++) {
      var b = view.getUint8(i);
      if (b >= 32 && b <= 126) out += String.fromCharCode(b);
    }
    return out.trim();
  }

  /* 解析完整的 ISO BMFF 缓冲（可以是完整小文件，也可以是提取出来的 ftyp + moov 拼接缓冲） */
  function parseMp4Buffer(buffer) {
    var view = ArrayBuffer.isView(buffer)
      ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new DataView(buffer);
    var info = {
      container: 'MP4 / ISO BMFF',
      majorBrand: '',
      brands: [],
      duration: 0,
      video: null,
      audio: null,
      encoder: '',
      fastStart: null
    };

    var moovPos = -1;
    var mdatPos = -1;

    function parseStbl(sStart, sEnd, track) {
      iterBoxes(view, sStart, sEnd, function (type, cStart, cEnd) {
        if (type === 'stsd' && cStart + 8 <= cEnd) {
          var entryCount = view.getUint32(cStart + 4);
          var ePos = cStart + 8;
          if (entryCount >= 1 && ePos + 8 <= cEnd) {
            var eSize = view.getUint32(ePos);
            var fourcc = readAscii(view, ePos + 4, 4);
            track.codec = fourcc;
            if (track.kind === 'vide' && ePos + 36 <= cEnd) {
              var w = view.getUint16(ePos + 32);
              var h = view.getUint16(ePos + 34);
              if (w > 0 && h > 0) {
                track.stsdWidth = w;
                track.stsdHeight = h;
              }
            } else if (track.kind === 'soun' && ePos + 36 <= cEnd) {
              track.channels = view.getUint16(ePos + 24);
              track.sampleRate = view.getUint32(ePos + 32) >>> 16;
            }
            if (eSize < 8) return;
          }
        } else if (type === 'stts' && cStart + 8 <= cEnd) {
          var count = view.getUint32(cStart + 4);
          var pos = cStart + 8;
          var samples = 0;
          var totalDelta = 0;
          var uniqueDeltas = {};
          var uniqueCount = 0;
          for (var i = 0; i < count && pos + 8 <= cEnd; i++, pos += 8) {
            var sc = view.getUint32(pos);
            var sd = view.getUint32(pos + 4);
            samples += sc;
            totalDelta += sc * sd;
            if (sc > 0 && sd > 0 && !uniqueDeltas[sd]) {
              uniqueDeltas[sd] = true;
              uniqueCount++;
            }
          }
          track.sampleCount = samples;
          track.sttsDeltaTotal = totalDelta;
          track.vfr = uniqueCount > 2;
        } else if (type === 'stsz' && cStart + 12 <= cEnd) {
          var fixedSize = view.getUint32(cStart + 4);
          var sampleNum = view.getUint32(cStart + 8);
          if (fixedSize > 0) {
            track.streamBytes = fixedSize * sampleNum;
          } else {
            var sum = 0;
            var p = cStart + 12;
            var limit = Math.min(sampleNum, Math.floor((cEnd - p) / 4));
            for (var j = 0; j < limit; j++, p += 4) {
              sum += view.getUint32(p);
            }
            track.streamBytes = sum;
          }
        }
      });
    }

    function parseTrak(tStart, tEnd) {
      var track = {
        kind: '',
        width: 0,
        height: 0,
        stsdWidth: 0,
        stsdHeight: 0,
        timescale: 0,
        duration: 0,
        codec: '',
        sampleCount: 0,
        sttsDeltaTotal: 0,
        vfr: false,
        streamBytes: 0,
        channels: 0,
        sampleRate: 0
      };

      function walkTrak(start, end) {
        iterBoxes(view, start, end, function (type, cStart, cEnd) {
          if (type === 'tkhd' && cStart + 4 <= cEnd) {
            var ver = view.getUint8(cStart);
            var whOff = ver === 1 ? cStart + 88 : cStart + 76;
            if (whOff + 8 <= cEnd) {
              track.width = Math.round(view.getUint32(whOff) / 65536);
              track.height = Math.round(view.getUint32(whOff + 4) / 65536);
            }
          } else if (type === 'mdia' || type === 'minf') {
            walkTrak(cStart, cEnd);
          } else if (type === 'mdhd' && cStart + 24 <= cEnd) {
            var mver = view.getUint8(cStart);
            if (mver === 1 && cStart + 32 <= cEnd) {
              track.timescale = view.getUint32(cStart + 20);
              track.duration = readUint64(view, cStart + 24);
            } else {
              track.timescale = view.getUint32(cStart + 12);
              track.duration = view.getUint32(cStart + 16);
            }
          } else if (type === 'hdlr' && cStart + 12 <= cEnd) {
            track.kind = readAscii(view, cStart + 8, 4);
          } else if (type === 'stbl') {
            parseStbl(cStart, cEnd, track);
          }
        });
      }

      walkTrak(tStart, tEnd);

      var durSec = track.timescale > 0 && track.duration > 0 ? track.duration / track.timescale : 0;
      if (track.kind === 'vide' && !info.video) {
        var fps = 0;
        if (track.sampleCount > 0 && track.timescale > 0 && track.sttsDeltaTotal > 0) {
          fps = (track.sampleCount * track.timescale) / track.sttsDeltaTotal;
        } else if (track.sampleCount > 0 && durSec > 0) {
          fps = track.sampleCount / durSec;
        }
        info.video = {
          width: track.stsdWidth || track.width,
          height: track.stsdHeight || track.height,
          displayWidth: track.width || track.stsdWidth,
          displayHeight: track.height || track.stsdHeight,
          codec: track.codec,
          fps: fps,
          vfr: track.vfr,
          duration: durSec,
          streamBytes: track.streamBytes,
          bitrate: durSec > 0 && track.streamBytes > 0 ? (track.streamBytes * 8) / durSec : 0
        };
      } else if (track.kind === 'soun' && !info.audio) {
        info.audio = {
          codec: track.codec,
          channels: track.channels,
          sampleRate: track.sampleRate,
          duration: durSec,
          streamBytes: track.streamBytes,
          bitrate: durSec > 0 && track.streamBytes > 0 ? (track.streamBytes * 8) / durSec : 0
        };
      }
    }

    function parseUdta(uStart, uEnd) {
      iterBoxes(view, uStart, uEnd, function (type, cStart, cEnd) {
        if (type === 'meta' && cStart + 4 < cEnd) {
          parseUdta(cStart + 4, cEnd);
        } else if (type === 'ilst') {
          parseUdta(cStart, cEnd);
        } else if (type === '\xA9too' || type === '©too') {
          iterBoxes(view, cStart, cEnd, function (subType, dStart, dEnd) {
            if (subType === 'data' && dStart + 8 < dEnd) {
              var tag = extractPrintableTag(view, dStart + 8, dEnd);
              if (tag) info.encoder = tag;
            }
          });
        }
      });
    }

    iterBoxes(view, 0, view.byteLength, function (type, cStart, cEnd, boxPos) {
      if (type === 'ftyp' && cStart + 8 <= cEnd) {
        info.majorBrand = readAscii(view, cStart, 4).trim();
        var brands = [];
        for (var p = cStart + 8; p + 4 <= cEnd; p += 4) {
          var b = readAscii(view, p, 4).trim();
          if (b && brands.indexOf(b) === -1) brands.push(b);
        }
        info.brands = brands;
        if (info.majorBrand === 'qt') info.container = 'QuickTime MOV (qt)';
        else if (info.majorBrand) info.container = 'MP4 (' + info.majorBrand + ')';
      } else if (type === 'mdat') {
        if (mdatPos < 0) mdatPos = boxPos;
      } else if (type === 'moov') {
        moovPos = boxPos;
        iterBoxes(view, cStart, cEnd, function (subType, sStart, sEnd) {
          if (subType === 'mvhd' && sStart + 24 <= sEnd) {
            var ver = view.getUint8(sStart);
            var ts, dur;
            if (ver === 1 && sStart + 32 <= sEnd) {
              ts = view.getUint32(sStart + 20);
              dur = readUint64(view, sStart + 24);
            } else {
              ts = view.getUint32(sStart + 12);
              dur = view.getUint32(sStart + 16);
            }
            if (ts > 0 && dur > 0) info.duration = dur / ts;
          } else if (subType === 'trak') {
            parseTrak(sStart, sEnd);
          } else if (subType === 'udta') {
            parseUdta(sStart, sEnd);
          }
        });
      }
    });

    if (moovPos >= 0 && mdatPos >= 0) {
      info.fastStart = moovPos < mdatPos;
    }
    if (!info.duration && info.video && info.video.duration > 0) {
      info.duration = info.video.duration;
    }
    return info;
  }

  /* 解析 EBML / WebM / Matroska 头（读取 DocType、Info、Tracks） */
  function readVintId(bytes, pos) {
    if (pos >= bytes.length) return null;
    var first = bytes[pos];
    var len = 0;
    for (var mask = 0x80; mask > 0; mask >>= 1) {
      len++;
      if (first & mask) break;
    }
    if (len === 0 || len > 4 || pos + len > bytes.length) return null;
    var val = 0;
    for (var i = 0; i < len; i++) val = val * 256 + bytes[pos + i];
    return { id: val, length: len };
  }

  function readVintSize(bytes, pos) {
    if (pos >= bytes.length) return null;
    var first = bytes[pos];
    var len = 0;
    var mask = 0x80;
    while (mask > 0 && (first & mask) === 0) {
      len++;
      mask >>= 1;
    }
    len += 1;
    if (len > 8 || pos + len > bytes.length) return null;
    var val = first & (mask - 1);
    var allOnes = val === (mask - 1);
    for (var i = 1; i < len; i++) {
      val = val * 256 + bytes[pos + i];
      if (bytes[pos + i] !== 0xff) allOnes = false;
    }
    return { size: allOnes ? -1 : val, length: len };
  }

  function readEbmlUint(bytes, start, len) {
    var v = 0;
    for (var i = 0; i < len; i++) v = v * 256 + bytes[start + i];
    return v;
  }

  function readEbmlFloat(view, start, len) {
    if (len === 4) return view.getFloat32(start);
    if (len === 8) return view.getFloat64(start);
    return 0;
  }

  function readEbmlStr(bytes, start, len) {
    var out = '';
    for (var i = 0; i < len; i++) {
      var b = bytes[start + i];
      if (b === 0) break;
      out += String.fromCharCode(b);
    }
    return out;
  }

  function parseEbmlBuffer(buffer) {
    var bytes = ArrayBuffer.isView(buffer)
      ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new Uint8Array(buffer);
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 4 || bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) {
      return null;
    }

    var info = {
      container: 'WebM / Matroska',
      majorBrand: '',
      brands: [],
      duration: 0,
      video: null,
      audio: null,
      encoder: '',
      fastStart: null
    };
    var timestampScale = 1000000;
    var rawDuration = 0;

    function walk(start, end, depth, ctx) {
      var pos = start;
      while (pos < end && depth < 6) {
        var idObj = readVintId(bytes, pos);
        if (!idObj) break;
        pos += idObj.length;
        var szObj = readVintSize(bytes, pos);
        if (!szObj) break;
        pos += szObj.length;
        var dataStart = pos;
        var dataEnd = szObj.size < 0 ? end : Math.min(end, dataStart + szObj.size);
        var dataLen = dataEnd - dataStart;

        var id = idObj.id;
        if (id === 0x1a45dfa3 || id === 0x18538067 || id === 0x1549a966 || id === 0x1654ae6b) {
          /* EBML, Segment, Info, Tracks */
          walk(dataStart, dataEnd, depth + 1, ctx);
        } else if (id === 0xae) {
          /* TrackEntry */
          var tr = { type: 0, codec: '', defaultDuration: 0, width: 0, height: 0, sampleRate: 0, channels: 0 };
          walk(dataStart, dataEnd, depth + 1, tr);
          if (tr.type === 1 && !info.video) {
            info.video = {
              width: tr.width,
              height: tr.height,
              displayWidth: tr.width,
              displayHeight: tr.height,
              codec: tr.codec,
              fps: tr.defaultDuration > 0 ? 1e9 / tr.defaultDuration : 0,
              vfr: false,
              duration: 0,
              streamBytes: 0,
              bitrate: 0
            };
          } else if (tr.type === 2 && !info.audio) {
            info.audio = {
              codec: tr.codec,
              channels: tr.channels,
              sampleRate: tr.sampleRate,
              duration: 0,
              streamBytes: 0,
              bitrate: 0
            };
          }
        } else if (id === 0xe0 || id === 0xe1) {
          /* Video / Audio sub-element inside TrackEntry */
          walk(dataStart, dataEnd, depth + 1, ctx);
        } else if (id === 0x4282) {
          var docType = readEbmlStr(bytes, dataStart, dataLen);
          info.majorBrand = docType;
          info.container = docType === 'webm' ? 'WebM (EBML)' : 'Matroska (' + docType + ')';
        } else if (id === 0x2ad7b1) {
          timestampScale = readEbmlUint(bytes, dataStart, dataLen) || 1000000;
        } else if (id === 0x4489) {
          rawDuration = readEbmlFloat(view, dataStart, dataLen);
        } else if (id === 0x4d80 || id === 0x5741) {
          var app = readEbmlStr(bytes, dataStart, dataLen).trim();
          if (app && !info.encoder) info.encoder = app;
        } else if (ctx) {
          if (id === 0x83) ctx.type = readEbmlUint(bytes, dataStart, dataLen);
          else if (id === 0x86) ctx.codec = readEbmlStr(bytes, dataStart, dataLen);
          else if (id === 0x23e383) ctx.defaultDuration = readEbmlUint(bytes, dataStart, dataLen);
          else if (id === 0xb0) ctx.width = readEbmlUint(bytes, dataStart, dataLen);
          else if (id === 0xba) ctx.height = readEbmlUint(bytes, dataStart, dataLen);
          else if (id === 0xb5) ctx.sampleRate = Math.round(readEbmlFloat(view, dataStart, dataLen));
          else if (id === 0x9f) ctx.channels = readEbmlUint(bytes, dataStart, dataLen);
        }

        if (id === 0x1f43b675) {
          /* 到 Cluster 媒体数据段就停，无需遍历整段音视频帧 */
          break;
        }
        if (szObj.size < 0) break;
        pos = dataEnd;
      }
    }

    walk(0, bytes.length, 0, null);
    if (rawDuration > 0) {
      info.duration = (rawDuration * timestampScale) / 1e9;
    }
    return info;
  }

  /* 针对大 MP4/MOV 文件，仅按顶层 box 偏移跳跃查找 ftyp 与 moov，避免把几 GB 文件全读入内存 */
  async function extractMp4Headers(file) {
    var offset = 0;
    var ftypBuf = null;
    var moovBuf = null;
    var moovPos = -1;
    var mdatPos = -1;
    var steps = 0;

    while (offset + 8 <= file.size && steps < 64) {
      steps++;
      var headBuf = await file.slice(offset, Math.min(file.size, offset + 16)).arrayBuffer();
      if (headBuf.byteLength < 8) break;
      var hv = new DataView(headBuf);
      var size = hv.getUint32(0);
      var type = readAscii(hv, 4, 4);
      var headerLen = 8;
      if (size === 1 && headBuf.byteLength >= 16) {
        size = readUint64(hv, 8);
        headerLen = 16;
      } else if (size === 0) {
        size = file.size - offset;
      }
      if (size < headerLen) break;

      if (type === 'ftyp' && size <= 1048576) {
        ftypBuf = new Uint8Array(await file.slice(offset, offset + size).arrayBuffer());
      } else if (type === 'mdat' && mdatPos < 0) {
        mdatPos = offset;
      } else if (type === 'moov') {
        moovPos = offset;
        /* moov 元数据通常几 KB 到几 MB，上限 32MB 防异常大箱子占满内存 */
        if (size <= 33554432) {
          moovBuf = new Uint8Array(await file.slice(offset, offset + size).arrayBuffer());
        }
      }
      offset += size;
      if (ftypBuf && moovBuf && mdatPos >= 0) break;
    }

    if (!ftypBuf && !moovBuf) return null;
    var totalLen = (ftypBuf ? ftypBuf.byteLength : 0) + (moovBuf ? moovBuf.byteLength : 0);
    var combined = new Uint8Array(totalLen);
    var cursor = 0;
    if (ftypBuf) { combined.set(ftypBuf, cursor); cursor += ftypBuf.byteLength; }
    if (moovBuf) { combined.set(moovBuf, cursor); }
    var parsed = parseMp4Buffer(combined.buffer);
    if (moovPos >= 0 && mdatPos >= 0) parsed.fastStart = moovPos < mdatPos;
    return parsed;
  }

  function evaluateVideoSpec(meta) {
    var w = meta.width || 0;
    var h = meta.height || 0;
    var dur = meta.duration || 0;
    var fps = meta.fps || 0;
    var totalBps = dur > 0 && meta.fileSize > 0 ? (meta.fileSize * 8) / dur : 0;
    var vBps = meta.videoBitrate || totalBps;
    var bpp = (w > 0 && h > 0 && fps > 0 && vBps > 0) ? vBps / (w * h * fps) : 0;

    var notes = [];
    var level = 'ok';
    var title = T('容器与规格参数完整', 'Container & Stream Specs Verified');

    if (!w || !h) {
      level = 'warn';
      title = T('未能解析到完整视频轨尺寸', 'Incomplete Video Track Metadata');
      notes.push(T('文件可能采用非标准封装、加密轨道或受限编码。', 'The container may use non-standard packaging or an unsupported track format.'));
    } else {
      if (meta.browserWidth && meta.browserHeight && (meta.browserWidth !== w || meta.browserHeight !== h)) {
        level = 'warn';
        notes.push(T(
          '容器声明尺寸（' + w + '×' + h + '）与浏览器解码尺寸（' + meta.browserWidth + '×' + meta.browserHeight + '）不一致，可能存在非方形像素比（SAR）或旋转矩阵。',
          'Container size (' + w + 'x' + h + ') differs from browser decoded size (' + meta.browserWidth + 'x' + meta.browserHeight + '), likely due to non-square SAR or rotation metadata.'
        ));
      }
      if (Math.min(w, h) >= 1080 && vBps > 0 && vBps < 2000000) {
        level = 'warn';
        title = T('高分辨率但码率明显偏低', 'High Resolution with Low Bitrate');
        notes.push(T(
          '标称 ' + resolutionTier(w, h) + ' 但码率仅 ' + formatBitrate(vBps) + '，可能经过强压缩或由低清素材拉伸封装。',
          'Nominal ' + resolutionTier(w, h) + ' at only ' + formatBitrate(vBps) + ' — likely heavily re-compressed or upscaled from lower-res source.'
        ));
      } else if (bpp > 0 && bpp < 0.035) {
        level = 'warn';
        notes.push(T('码率密度偏低（BPP ' + bpp.toFixed(3) + '），快速运动画面可能出现块状压缩痕迹。', 'Low bitrate density (BPP ' + bpp.toFixed(3) + '); fast motion may show compression artifacts.'));
      }
      if (!meta.audio) {
        notes.push(T('未检测到音频轨（常见于部分 AI 文生视频原始导出）。', 'No audio track detected (common in raw AI text-to-video exports).'));
      }
    }

    if (!notes.length) {
      notes.push(T(
        resolutionTier(w, h) + ' · ' + (fps ? fps.toFixed(2).replace(/\.00$/, '') + ' fps' : T('帧率未知', 'FPS unknown')) + ' · ' + formatBitrate(totalBps) + '，各项容器与码流参数协调。',
        resolutionTier(w, h) + ' · ' + (fps ? fps.toFixed(2).replace(/\.00$/, '') + ' fps' : 'FPS unknown') + ' · ' + formatBitrate(totalBps) + ' — container and stream parameters look consistent.'
      ));
    }

    return {
      level: level,
      title: title,
      note: notes.join(' '),
      totalBitrate: totalBps,
      bpp: bpp
    };
  }

  function formatReport(meta, evalRes) {
    var lines = [];
    lines.push('JudgeIP Local Video Spec Report');
    lines.push('File: ' + meta.fileName + ' (' + formatFileSize(meta.fileSize) + ')');
    lines.push('Container: ' + (meta.container || 'Unknown'));
    lines.push('Resolution: ' + (meta.width && meta.height ? meta.width + 'x' + meta.height + ' (' + resolutionTier(meta.width, meta.height) + ', ' + formatAspect(meta.width, meta.height) + ')' : 'Unknown'));
    lines.push('Duration: ' + formatDuration(meta.duration));
    lines.push('Frame Rate: ' + (meta.fps ? meta.fps.toFixed(2).replace(/\.00$/, '') + ' fps' + (meta.vfr ? ' (VFR)' : ' (CFR)') : 'Unknown'));
    lines.push('Total Bitrate: ' + formatBitrate(evalRes.totalBitrate));
    if (meta.videoCodec) lines.push('Video Codec: ' + friendlyCodec(meta.videoCodec));
    if (meta.audio) {
      lines.push('Audio: ' + [friendlyCodec(meta.audio.codec), meta.audio.channels ? meta.audio.channels + 'ch' : '', meta.audio.sampleRate ? meta.audio.sampleRate + ' Hz' : ''].filter(Boolean).join(' · '));
    } else {
      lines.push('Audio: None');
    }
    if (meta.encoder) lines.push('Muxer/Encoder: ' + meta.encoder);
    return lines.join('\n');
  }

  window.JudgeVideoCheck = {
    parseMp4Buffer: parseMp4Buffer,
    parseEbmlBuffer: parseEbmlBuffer,
    resolutionTier: resolutionTier,
    formatAspect: formatAspect,
    formatDuration: formatDuration,
    formatBitrate: formatBitrate,
    formatFileSize: formatFileSize,
    friendlyCodec: friendlyCodec,
    evaluateVideoSpec: evaluateVideoSpec,
    formatReport: formatReport
  };

  var root = document.getElementById('video-check');
  if (!root) return;

  var dropEl = root.querySelector('[data-vc-drop]');
  var inputEl = root.querySelector('[data-vc-input]');
  var fileNamePill = root.querySelector('[data-vc-filename]');
  var errorBox = root.querySelector('[data-vc-error]');
  var errorText = root.querySelector('[data-vc-error-text]');
  var resultsBox = root.querySelector('[data-vc-results]');
  var summaryLine = root.querySelector('[data-vc-summary-line]');
  var copyBtn = root.querySelector('[data-vc-copy]');
  var clearBtn = root.querySelector('[data-vc-clear]');
  var verdictEl = root.querySelector('[data-vc-verdict]');
  var verdictTitle = root.querySelector('[data-vc-verdict-title]');
  var verdictNote = root.querySelector('[data-vc-verdict-note]');
  var resEl = root.querySelector('[data-vc-res]');
  var resSubEl = root.querySelector('[data-vc-res-sub]');
  var fpsEl = root.querySelector('[data-vc-fps]');
  var fpsSubEl = root.querySelector('[data-vc-fps-sub]');
  var bitrateEl = root.querySelector('[data-vc-bitrate]');
  var bitrateSubEl = root.querySelector('[data-vc-bitrate-sub]');
  var durEl = root.querySelector('[data-vc-duration]');
  var sizeEl = root.querySelector('[data-vc-size]');
  var fileMetaEl = root.querySelector('[data-vc-file-meta]');
  var containerEl = root.querySelector('[data-vc-container]');
  var vcodecEl = root.querySelector('[data-vc-vcodec]');
  var vbitrateEl = root.querySelector('[data-vc-vbitrate]');
  var audioEl = root.querySelector('[data-vc-audio]');
  var encoderEl = root.querySelector('[data-vc-encoder]');
  var browserCheckEl = root.querySelector('[data-vc-browser-check]');

  var activeBlobUrl = null;
  var lastReportText = '';

  function revokeBlob() {
    if (activeBlobUrl) {
      try { URL.revokeObjectURL(activeBlobUrl); } catch (e) { /* ignore */ }
      activeBlobUrl = null;
    }
  }

  function showError(msg) {
    if (!errorBox || !errorText) return;
    errorText.textContent = msg;
    errorBox.hidden = !msg;
  }

  function probeBrowserVideo(file) {
    return new Promise(function (resolve) {
      revokeBlob();
      if (!window.URL || !URL.createObjectURL) {
        resolve({ playable: false, width: 0, height: 0, duration: 0 });
        return;
      }
      var url = URL.createObjectURL(file);
      activeBlobUrl = url;
      var video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      var done = false;
      var timer = window.setTimeout(function () {
        finish({ playable: false, width: 0, height: 0, duration: 0 });
      }, 3500);

      function finish(res) {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        video.removeAttribute('src');
        try { video.load(); } catch (e) { /* ignore */ }
        revokeBlob();
        resolve(res);
      }

      video.addEventListener('loadedmetadata', function () {
        finish({
          playable: true,
          width: video.videoWidth || 0,
          height: video.videoHeight || 0,
          duration: isFinite(video.duration) ? video.duration : 0
        });
      });
      video.addEventListener('error', function () {
        finish({ playable: false, width: 0, height: 0, duration: 0 });
      });
      video.src = url;
    });
  }

  async function inspectFile(file) {
    if (!file) return;
    showError('');
    if (fileNamePill) {
      fileNamePill.textContent = file.name + ' · ' + formatFileSize(file.size);
      fileNamePill.hidden = false;
    }

    try {
      var headBytes = new Uint8Array(await file.slice(0, Math.min(file.size, 16)).arrayBuffer());
      var parsed = null;
      var isEbml = headBytes.length >= 4 && headBytes[0] === 0x1a && headBytes[1] === 0x45 && headBytes[2] === 0xdf && headBytes[3] === 0xa3;

      if (isEbml) {
        var ebmlSlice = await file.slice(0, Math.min(file.size, 2 * 1024 * 1024)).arrayBuffer();
        parsed = parseEbmlBuffer(ebmlSlice);
      } else {
        parsed = await extractMp4Headers(file);
      }

      var browser = await probeBrowserVideo(file);

      if (!parsed && !browser.playable) {
        if (resultsBox) resultsBox.hidden = true;
        showError(T(
          '无法识别该文件的视频容器头，且浏览器不支持解码。请确认选择的是有效的 MP4、MOV 或 WebM 视频文件。',
          'Could not parse container headers and the browser could not decode this file. Please choose a valid MP4, MOV or WebM video.'
        ));
        return;
      }

      var v = parsed && parsed.video ? parsed.video : null;
      var a = parsed && parsed.audio ? parsed.audio : null;
      var width = (v && v.width) || browser.width || 0;
      var height = (v && v.height) || browser.height || 0;
      var duration = (parsed && parsed.duration) || (v && v.duration) || browser.duration || 0;
      var fps = (v && v.fps) || 0;

      var meta = {
        fileName: file.name,
        mime: file.type || T('未声明', 'Not declared'),
        fileSize: file.size,
        container: (parsed && parsed.container) || (file.type || T('仅由浏览器解码识别', 'Browser decoder only')),
        brands: (parsed && parsed.brands) || [],
        width: width,
        height: height,
        browserWidth: browser.width,
        browserHeight: browser.height,
        browserPlayable: browser.playable,
        duration: duration,
        fps: fps,
        vfr: !!(v && v.vfr),
        videoCodec: (v && v.codec) || '',
        videoBitrate: (v && v.bitrate) || 0,
        audio: a,
        encoder: (parsed && parsed.encoder) || '',
        fastStart: parsed ? parsed.fastStart : null
      };

      var evalRes = evaluateVideoSpec(meta);
      lastReportText = formatReport(meta, evalRes);

      if (resultsBox) resultsBox.hidden = false;
      if (summaryLine) summaryLine.textContent = meta.fileName;
      if (verdictEl && verdictTitle && verdictNote) {
        verdictEl.hidden = false;
        verdictEl.classList.remove('is-ok', 'is-warn');
        verdictEl.classList.add(evalRes.level === 'ok' ? 'is-ok' : 'is-warn');
        verdictTitle.textContent = evalRes.title;
        verdictNote.textContent = evalRes.note;
      }

      if (resEl) resEl.textContent = width && height ? width + ' × ' + height : '--';
      if (resSubEl) resSubEl.textContent = width && height ? resolutionTier(width, height) + ' · ' + formatAspect(width, height) : '--';
      if (fpsEl) fpsEl.textContent = fps ? fps.toFixed(2).replace(/\.00$/, '') + ' fps' : T('未提供', 'N/A');
      if (fpsSubEl) fpsSubEl.textContent = fps ? (meta.vfr ? T('可变帧率 (VFR)', 'Variable Frame Rate (VFR)') : T('恒定帧率 (CFR)', 'Constant Frame Rate (CFR)')) : T('容器未写入帧率表', 'No frame timing table');
      if (bitrateEl) bitrateEl.textContent = formatBitrate(evalRes.totalBitrate);
      if (bitrateSubEl) bitrateSubEl.textContent = evalRes.bpp > 0 ? 'BPP ' + evalRes.bpp.toFixed(3) : T('总文件均码率', 'Overall file average');
      if (durEl) durEl.textContent = formatDuration(duration);
      if (sizeEl) sizeEl.textContent = formatFileSize(file.size);

      if (fileMetaEl) fileMetaEl.textContent = meta.fileName + ' · ' + meta.mime;
      if (containerEl) {
        containerEl.textContent = meta.container + (meta.brands.length ? ' [' + meta.brands.join(', ') + ']' : '');
      }
      if (vcodecEl) vcodecEl.textContent = meta.videoCodec ? friendlyCodec(meta.videoCodec) : T('未在容器头中读到编码标记', 'Codec tag not found in header');
      if (vbitrateEl) {
        var vbParts = [];
        if (meta.videoBitrate > 0) vbParts.push(T('视频轨 ', 'Video ') + formatBitrate(meta.videoBitrate));
        else vbParts.push(T('总码率 ', 'Total ') + formatBitrate(evalRes.totalBitrate));
        if (evalRes.bpp > 0) vbParts.push('BPP ' + evalRes.bpp.toFixed(3));
        vbitrateEl.textContent = vbParts.join(' · ');
      }
      if (audioEl) {
        if (meta.audio) {
          var aParts = [friendlyCodec(meta.audio.codec) || T('未知音频编码', 'Unknown audio')];
          if (meta.audio.channels) aParts.push(meta.audio.channels + T(' 声道', ' ch'));
          if (meta.audio.sampleRate) aParts.push((meta.audio.sampleRate / 1000).toFixed(1).replace(/\.0$/, '') + ' kHz');
          if (meta.audio.bitrate > 0) aParts.push(formatBitrate(meta.audio.bitrate));
          audioEl.textContent = aParts.join(' · ');
        } else {
          audioEl.textContent = T('无音轨（静音视频）', 'No audio track');
        }
      }
      if (encoderEl) {
        var eParts = [];
        if (meta.fastStart === true) eParts.push(T('moov 前置（支持边下边播 FastStart）', 'moov-first (FastStart)'));
        else if (meta.fastStart === false) eParts.push(T('moov 后置', 'moov at end'));
        if (meta.encoder) eParts.push(meta.encoder);
        encoderEl.textContent = eParts.length ? eParts.join(' · ') : T('未写入编码器标签', 'No muxer tag present');
      }
      if (browserCheckEl) {
        browserCheckEl.textContent = browser.playable
          ? T('当前浏览器可解码 · ' + browser.width + '×' + browser.height + ' · ' + formatDuration(browser.duration), 'Playable in this browser · ' + browser.width + 'x' + browser.height + ' · ' + formatDuration(browser.duration))
          : T('当前浏览器无法原生解码该编码（容器头已正常读取）', 'Not natively playable in this browser (headers parsed directly)');
      }
    } catch (err) {
      if (resultsBox) resultsBox.hidden = true;
      showError(T('解析文件时发生异常，文件可能已损坏或不完整。', 'Failed to parse this file; it may be truncated or corrupted.'));
    }
  }

  function clearAll() {
    revokeBlob();
    lastReportText = '';
    if (inputEl) inputEl.value = '';
    if (fileNamePill) fileNamePill.hidden = true;
    if (resultsBox) resultsBox.hidden = true;
    showError('');
  }

  if (inputEl) {
    inputEl.addEventListener('change', function () {
      var f = inputEl.files && inputEl.files[0];
      if (f) inspectFile(f);
    });
  }

  if (dropEl) {
    dropEl.addEventListener('dragover', function (e) {
      e.preventDefault();
      dropEl.classList.add('is-dragover');
    });
    dropEl.addEventListener('dragleave', function () {
      dropEl.classList.remove('is-dragover');
    });
    dropEl.addEventListener('drop', function (e) {
      e.preventDefault();
      dropEl.classList.remove('is-dragover');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) inspectFile(f);
    });
    dropEl.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && inputEl) {
        e.preventDefault();
        inputEl.click();
      }
    });
  }

  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (!lastReportText) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lastReportText).then(function () {
          copyBtn.textContent = T('已复制', 'Copied');
          window.setTimeout(function () { copyBtn.textContent = T('复制参数报告', 'Copy spec report'); }, 1600);
        }, function () {});
      }
    });
  }

  if (clearBtn) clearBtn.addEventListener('click', clearAll);

  function onBeforeSwap() {
    revokeBlob();
    document.removeEventListener('judgeip:before-swap', onBeforeSwap);
  }
  document.addEventListener('judgeip:before-swap', onBeforeSwap);
})();
