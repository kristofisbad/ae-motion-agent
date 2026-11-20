    // ---- RigStack v1 (shared with AutoCarousel) ----

    function rigStackParse(expression) {
        var text = String(expression || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        while (text.length > 0 && text.charAt(text.length - 1) === "\n") {
            text = text.substring(0, text.length - 1);
        }
        if (text === "") return null;
        var lines = text.split("\n");
        if (lines.length < 3 || lines[0] !== "// RigStack:v1" ||
                lines[1] !== "var rigStackValue = value;" ||
                lines[lines.length - 1] !== "rigStackValue;") {
            return null;
        }
        var blocks = [];
        for (var i = 2; i < lines.length - 1; i++) {
            var line = lines[i];
            if (line === "") continue;
            var owner = "";
            var endMarker = "";
            if (line.indexOf("// AutoCarousel:v11:") === 0 && line.length > 26 &&
                    line.substring(line.length - 6) === " begin") {
                owner = "AutoCarousel";
                endMarker = "// AutoCarousel:v11 end";
            } else if (line.indexOf("// ProxRig:v10:") === 0 && line.length > 21 &&
                    line.substring(line.length - 6) === " begin") {
                owner = "ProxRig";
                endMarker = "// ProxRig:v10 end";
            } else {
                return null;
            }
            var endIndex = -1;
            for (var j = i + 1; j < lines.length - 1; j++) {
                if (lines[j] === endMarker) {
                    endIndex = j;
                    break;
                }
                if (lines[j].indexOf("// AutoCarousel:") === 0 || lines[j].indexOf("// ProxRig:") === 0) {
                    return null;
                }
            }
            if (endIndex < 0) return null;
            blocks.push({
                owner: owner,
                header: line,
                text: lines.slice(i, endIndex + 1).join("\n")
            });
            i = endIndex;
        }
        return { blocks: blocks };
    }

    function rigStackBuild(blocks) {
        if (!blocks || blocks.length === 0) return "";
        var ac = [];
        var pr = [];
        for (var i = 0; i < blocks.length; i++) {
            if (blocks[i].owner === "AutoCarousel") ac.push(blocks[i].text);
            else if (blocks[i].owner === "ProxRig") pr.push(blocks[i].text);
        }
        var ordered = ac.concat(pr);
        if (ordered.length === 0) return "";
        return "// RigStack:v1\nvar rigStackValue = value;\n" + ordered.join("\n") + "\nrigStackValue;";
    }

    function rigStackWithout(expression, ownerPrefix) {
        var parsed = rigStackParse(expression);
        if (!parsed) return String(expression || "");
        var kept = [];
        for (var i = 0; i < parsed.blocks.length; i++) {
            var block = parsed.blocks[i];
            var match = block.owner === ownerPrefix ||
                block.header.indexOf(ownerPrefix) === 0 ||
                block.header.indexOf("// " + ownerPrefix) === 0;
            if (!match) kept.push(block);
        }
        return rigStackBuild(kept);
    }

    function rigStackWith(expression, blockText) {
        var block = String(blockText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        while (block.length > 0 && block.charAt(block.length - 1) === "\n") {
            block = block.substring(0, block.length - 1);
        }
        var blockLines = block.split("\n");
        var header = blockLines.length > 0 ? blockLines[0] : "";
        var footer = blockLines.length > 1 ? blockLines[blockLines.length - 1] : "";
        var owner = "";
        if (header.indexOf("// AutoCarousel:v11:") === 0 && header.length > 26 &&
                header.substring(header.length - 6) === " begin" &&
                footer === "// AutoCarousel:v11 end") {
            owner = "AutoCarousel";
        } else if (header.indexOf("// ProxRig:v10:") === 0 && header.length > 21 &&
                header.substring(header.length - 6) === " begin" &&
                footer === "// ProxRig:v10 end") {
            owner = "ProxRig";
        } else {
            return null;
        }
        var existing = String(expression || "");
        if (existing === "") {
            return rigStackBuild([{ owner: owner, header: header, text: block }]);
        }
        var parsed = rigStackParse(existing);
        if (!parsed) return null;
        var kept = [];
        for (var i = 0; i < parsed.blocks.length; i++) {
            if (parsed.blocks[i].owner !== owner) kept.push(parsed.blocks[i]);
        }
        kept.push({ owner: owner, header: header, text: block });
        return rigStackBuild(kept);
    }

    // ---- end of RigStack v1 ----
